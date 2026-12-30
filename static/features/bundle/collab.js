/* Live document for one bundle file (@codemirror/collab). Editor panes are mirrors of it. */

import { ChangeSet, EditorState, Text } from "@codemirror/state";
import { collab, getSyncedVersion, receiveUpdates, sendableUpdates } from "@codemirror/collab";

const IDLE_FLUSH_MS = 5000;
const FINAL_CLOSE_CODES = [4001, 4403, 4404];

export class LiveDoc {
  constructor({ code, fileId, content, canEdit, onContent, showToast }) {
    this.code = code;
    this.fileId = fileId;
    this.canEdit = canEdit;
    this.onContent = onContent;
    this.showToast = showToast;
    this.clientID = Math.random().toString(36).slice(2);
    this.mirrors = new Set();
    this.epoch = null;
    this.inflight = false;
    this.ready = false;
    this.closed = false;
    this.retries = 0;
    this.flushTimer = null;
    this._reset(content || "", 0);
    this._connect();
  }

  get text() { return this.state.doc.toString(); }
  // Stays editable while disconnected; unsent edits sync on reconnect
  get readOnly() { return this.epoch === null || !this.canEdit; }

  hasPending() {
    return this.epoch !== null && sendableUpdates(this.state).length > 0;
  }

  attach(mirror) {
    this.mirrors.add(mirror);
    mirror.reset(this.text, this.readOnly);
  }

  detach(mirror) {
    this.mirrors.delete(mirror);
  }

  localChange(changes, source) {
    this.state = this.state.update({ changes }).state;
    this.mirrors.forEach((m) => m !== source && m.apply(changes));
    this.onContent(this.text);
    this._push();
    this._scheduleFlush();
  }

  async flushNow() {
    for (let i = 0; i < 50 && (!this.ready || this.hasPending()); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!this.ready || this.hasPending()) return false;
    clearTimeout(this.flushTimer);
    if (!this.canEdit) return true;
    const response = await fetch(`/b/${this.code}/files/${this.fileId}/flush`, { method: "POST" });
    return response.ok;
  }

  close() {
    this.closed = true;
    clearTimeout(this.flushTimer);
    this.mirrors.clear();
    this.ws?.close();
  }

  _reset(doc, version) {
    const text = Text.of(doc.split("\n"));
    this.synced = text;
    this.state = EditorState.create({ doc: text, extensions: [collab({ startVersion: version, clientID: this.clientID })] });
  }

  _refreshMirrors() {
    this.mirrors.forEach((m) => m.reset(this.text, this.readOnly));
  }

  _connect() {
    const scheme = window.location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${scheme}://${window.location.host}/collab/ws/bundle-file/${this.code}/${this.fileId}`);
    this.ws.onmessage = (e) => this._onMessage(JSON.parse(e.data));
    this.ws.onclose = (e) => this._onClose(e.code);
  }

  _onClose(code) {
    this.ready = false;
    this.inflight = false;
    if (this.closed) return;
    if (FINAL_CLOSE_CODES.includes(code)) {
      this.canEdit = false;
      this._refreshMirrors();
      this.showToast(code === 4001 ? "Login required to edit." : "You no longer have access to this file.");
      return;
    }
    const delay = code === 4100 ? 0 : Math.min(1000 * 2 ** this.retries++, 30000);
    setTimeout(() => !this.closed && this._connect(), delay);
  }

  _send(message) {
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ ...message, epoch: this.epoch, version: getSyncedVersion(this.state) }));
    }
  }

  _push() {
    if (!this.ready || !this.canEdit || this.inflight) return;
    const updates = sendableUpdates(this.state).map((u) => ({ changes: u.changes.toJSON(), clientID: u.clientID }));
    if (!updates.length) return;
    this.inflight = true;
    this._send({ type: "push", updates });
  }

  _scheduleFlush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(async () => {
      if (this.hasPending()) return this._scheduleFlush();
      if (!(await this.flushNow())) this.showToast("Autosave failed. Retrying on the next edit.");
    }, IDLE_FLUSH_MS);
  }

  _onMessage(msg) {
    if (msg.type === "init") this._onInit(msg);
    else if (msg.type === "updates") this._onUpdates(msg);
    else if (msg.type === "error") {
      this.inflight = false;
      this.showToast(msg.message);
    }
  }

  _onInit(msg) {
    this.retries = 0;
    this.inflight = false;
    const wasReadOnly = this.readOnly;
    this.canEdit = msg.can_edit;
    this.ready = true;

    const revoked = !this.canEdit && this.hasPending();
    if (revoked || msg.epoch !== this.epoch) {
      const pending = this.epoch === null ? [] : sendableUpdates(this.state);
      // Unsent edits can be replayed only if the server text is what they were typed on
      const replay = pending.length && this.canEdit && msg.doc === this.synced.toString()
        ? pending.map((u) => u.changes).reduce((a, b) => a.compose(b))
        : null;
      if (pending.length && !replay) this.showToast("The file changed while you were offline. Unsent edits were discarded.");
      this.epoch = msg.epoch;
      this._reset(msg.doc, msg.version);
      if (replay) this.state = this.state.update({ changes: replay }).state;
      this.onContent(this.text);
      this._refreshMirrors();
    } else if (wasReadOnly !== this.readOnly) {
      this._refreshMirrors();
    }
    this._send({ type: "pull" });
  }

  _onUpdates(msg) {
    if (!this.ready) return;
    this.inflight = false;
    const synced = getSyncedVersion(this.state);
    if (msg.version > synced) return this._send({ type: "pull" });

    const updates = msg.updates.slice(synced - msg.version)
      .map((u) => ({ changes: ChangeSet.fromJSON(u.changes), clientID: u.clientID }));
    if (updates.length) {
      updates.forEach((u) => { this.synced = u.changes.apply(this.synced); });
      const transaction = receiveUpdates(this.state, updates);
      this.state = transaction.state;
      if (!transaction.changes.empty) {
        this.mirrors.forEach((m) => m.apply(transaction.changes));
        this.onContent(this.text);
      }
    }
    this._push();
  }
}
