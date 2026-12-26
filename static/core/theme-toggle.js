/**
 * CodeAlive — theme-toggle.js
 * Wires any #themeToggle button to the shared theme switch.
 * (Several pages had the button but no handler.)
 */
import { toggleTheme } from './theme.js';

const btn = document.getElementById('themeToggle');
if (btn) btn.addEventListener('click', () => toggleTheme());
