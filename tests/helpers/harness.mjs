// Utilitários compartilhados pelos testes. Cada variante de `near` preserva exatamente a assinatura e a
// tolerância do original: importe com alias (`import { nearRel as near } from './helpers/harness.mjs'`).
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Carregador de módulos ES gerados em tempo de teste: grava `code` em dir/m<N>.mjs e o importa.
export const makeLoader = (dir) => { let seq = 0; return (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); }; };

// Componente de netlist: { id, type, ports, params }.
export const C = (id, type, ports, params = {}) => ({ id, type, ports, params });

// near(a, b, tol, msg): tolerância absoluta obrigatória, mensagem opcional.
export const nearAbs = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (tol ${tol})`);
// near(a, b, tol = 1e-9): tolerância relativa a max(1, |b|).
export const nearRel = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
// near(a, b, tol = 1e-12): idem, com tolerância padrão 1e-12.
export const nearRel12 = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
// near(a, b): tolerância absoluta fixa 1e-12 (estrita, <).
export const nearFixed12 = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
