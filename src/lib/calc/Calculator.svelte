<script module lang="ts">
  /**
   * Calculadora flutuante: aberta pelo botão "Calculadora" do topo, fica por cima de qualquer
   * mesa e não pertence a nenhuma (não sincroniza nem entra nos backups). Posição e histórico
   * ficam neste dispositivo.
   */
  const KEY = 'mesa:calc';
  type Hist = { e: string; r: number };
  function load(): { x: number; y: number; history: Hist[] } {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      return { x: Number(s.x) || -1, y: Number(s.y) || 64, history: Array.isArray(s.history) ? s.history.slice(0, 30) : [] };
    } catch {
      return { x: -1, y: 64, history: [] };
    }
  }
  export const calcUi = $state({ open: false, ...load() });
  export function saveCalc() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ x: calcUi.x, y: calcUi.y, history: calcUi.history }));
    } catch {}
  }
</script>

<script lang="ts">
  import { CalcError, evaluate, formatResult, inputOf } from './calc';
  import { globalUi, raise } from '../global/global.svelte';

  let z = $state(raise());

  const W = 288;
  let expr = $state('');
  let err = $state('');
  let done = $state(false);
  let input = $state<HTMLInputElement>();
  let box = $state<HTMLDivElement>();
  let copied = $state(false);

  const preview = $derived.by(() => {
    if (!expr.trim()) return '';
    try {
      return formatResult(evaluate(expr));
    } catch {
      return '';
    }
  });

  // posição inicial: canto superior direito; depois, onde a pessoa deixou (sempre dentro da tela)
  const pos = $derived.by(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const x = calcUi.x < 0 ? vw - W - 16 : calcUi.x;
    return { x: Math.max(0, Math.min(x, vw - W)), y: Math.max(0, Math.min(calcUi.y, vh - 120)) };
  });

  $effect(() => {
    input?.focus();
  });

  function insert(s: string) {
    if (!input) return;
    if (done && /^[\d,(√]/.test(s)) expr = '';
    done = false;
    err = '';
    const a = input.selectionStart ?? expr.length;
    const b = input.selectionEnd ?? expr.length;
    expr = expr.slice(0, a) + s + expr.slice(b);
    const at = a + s.length;
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(at, at);
    });
  }

  function back() {
    done = false;
    err = '';
    if (!input) return;
    const a = input.selectionStart ?? expr.length;
    const b = input.selectionEnd ?? expr.length;
    const from = a === b ? Math.max(0, a - 1) : a;
    expr = expr.slice(0, from) + expr.slice(b);
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(from, from);
    });
  }

  function clear() {
    expr = '';
    err = '';
    done = false;
    input?.focus();
  }

  function equals() {
    if (!expr.trim()) return;
    try {
      const r = evaluate(expr);
      if (!done) {
        calcUi.history = [{ e: expr.trim(), r }, ...calcUi.history.filter((h) => h.e !== expr.trim())].slice(0, 30);
        saveCalc();
      }
      expr = inputOf(r);
      done = true;
      err = '';
    } catch (e) {
      err = e instanceof CalcError ? e.message : 'Não foi possível calcular.';
    }
    input?.focus();
  }

  /** Troca o sinal do número onde está o cursor (ou da conta inteira). */
  function negate() {
    if (!expr.trim()) return insert('−');
    try {
      const r = evaluate(expr);
      expr = inputOf(-r);
      done = true;
    } catch {
      expr = `−(${expr})`;
    }
    input?.focus();
  }

  async function copy() {
    let v = preview;
    if (!v) return;
    try {
      v = inputOf(evaluate(expr));
      await navigator.clipboard.writeText(v);
      copied = true;
      setTimeout(() => (copied = false), 1200);
    } catch {}
  }

  function keys(ev: KeyboardEvent) {
    if (ev.key === 'Enter' || (ev.key === '=' && !ev.ctrlKey)) {
      ev.preventDefault();
      equals();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      calcUi.open = false;
    } else if (done && ev.key.length === 1 && /[\d,.(]/.test(ev.key) && !ev.ctrlKey && !ev.metaKey) {
      // depois do "=", um número começa uma conta nova
      expr = '';
      done = false;
    } else if (ev.key.length === 1 || ev.key === 'Backspace' || ev.key === 'Delete') {
      done = false;
      err = '';
    }
    ev.stopPropagation(); // atalhos da mesa não disparam enquanto se digita aqui
  }

  // arrastar pelo título
  let drag: { dx: number; dy: number } | null = null;
  function down(ev: PointerEvent) {
    if ((ev.target as HTMLElement).closest('button')) return;
    drag = { dx: ev.clientX - pos.x, dy: ev.clientY - pos.y };
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
  }
  function move(ev: PointerEvent) {
    if (!drag) return;
    calcUi.x = ev.clientX - drag.dx;
    calcUi.y = ev.clientY - drag.dy;
  }
  function up() {
    if (!drag) return;
    drag = null;
    calcUi.x = pos.x;
    calcUi.y = pos.y;
    saveCalc();
  }

  const KEYS: [string, string, string?][] = [
    ['C', 'clear', 'Limpar'], ['(', '('], [')', ')'], ['⌫', 'back', 'Apagar'],
    ['√', '√', 'Raiz quadrada'], ['xʸ', '^', 'Potência'], ['%', '%', 'Porcentagem'], ['÷', '÷', 'Dividir'],
    ['7', '7'], ['8', '8'], ['9', '9'], ['×', '×', 'Multiplicar'],
    ['4', '4'], ['5', '5'], ['6', '6'], ['−', '−', 'Subtrair'],
    ['1', '1'], ['2', '2'], ['3', '3'], ['+', '+', 'Somar'],
    ['±', 'neg', 'Trocar o sinal'], ['0', '0'], [',', ',', 'Vírgula'], ['=', 'eq', 'Igual']
  ];
  function press(k: string) {
    if (k === 'clear') clear();
    else if (k === 'back') back();
    else if (k === 'neg') negate();
    else if (k === 'eq') equals();
    else {
      if (done && /^[+\-−×÷^%]/.test(k)) done = false; // continua a partir do resultado
      insert(k);
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="calc" class:hidden={globalUi.hidden} role="dialog" aria-label="Calculadora" tabindex="-1" bind:this={box} style="left:{pos.x}px;top:{pos.y}px;width:{W}px;z-index:{z}" onkeydown={keys} onpointerdowncapture={() => (z = raise())}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="hd" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    <b>Calculadora</b>
    <button class="hb" type="button" aria-label="Fechar a calculadora" title="Fechar (Esc)" onclick={() => (calcUi.open = false)}>✕</button>
  </div>
  <div class="disp">
    <input class="inp" type="text" inputmode="decimal" aria-label="Conta" spellcheck="false" autocomplete="off" bind:this={input} bind:value={expr} placeholder="0" />
    <div class="res" aria-live="polite">
      {#if err}<span class="err">{err}</span>
      {:else if preview && !done}<span class="muted">= {preview}</span>
      {:else if done && preview}<span class="muted">resultado</span>{/if}
      {#if preview}<button class="linkbtn" type="button" onclick={copy}>{copied ? 'Copiado' : 'Copiar'}</button>{/if}
    </div>
  </div>
  <div class="pad">
    {#each KEYS as [label, k, name] (k)}
      <button type="button" class="k" class:op={/[÷×−+^%√]/.test(k)} class:eq={k === 'eq'} class:fn={['clear', 'back', '(', ')', 'neg'].includes(k)} aria-label={name ?? label} onclick={() => press(k)}>{label}</button>
    {/each}
  </div>
  {#if calcUi.history.length}
    <details class="hist">
      <summary>Histórico ({calcUi.history.length})</summary>
      <ul>
        {#each calcUi.history as h, i (i)}
          <li><button type="button" title="Usar este resultado" onclick={() => insert(inputOf(h.r))}><span class="muted">{h.e} =</span> <b>{formatResult(h.r)}</b></button></li>
        {/each}
      </ul>
      <button class="linkbtn" type="button" onclick={() => { calcUi.history = []; saveCalc(); }}>Limpar o histórico</button>
    </details>
  {/if}
</div>

<style>
  .calc.hidden { display: none; }
  .calc { position: fixed; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22); display: flex; flex-direction: column; overflow: hidden; font-size: 13px; }
  .hd { display: flex; align-items: center; justify-content: space-between; padding: 6px 8px 6px 12px; cursor: move; user-select: none; border-bottom: 1px solid var(--line); background: var(--panel-2); touch-action: none; }
  .disp { padding: 8px 10px 4px; display: flex; flex-direction: column; gap: 2px; }
  .disp .inp { font: 500 22px/1.2 var(--f-mono, monospace); text-align: right; padding: 6px 8px; width: 100%; box-sizing: border-box; }
  .res { min-height: 18px; display: flex; justify-content: flex-end; gap: 8px; align-items: center; font-size: 12.5px; }
  .err { color: var(--warn); }
  .pad { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; padding: 8px 10px 10px; }
  .k { height: 38px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel); color: var(--ink); font: 500 16px var(--f-ui); cursor: pointer; }
  .k:hover { background: var(--panel-2); }
  .k.op { color: var(--accent); font-weight: 700; }
  .k.fn { background: var(--panel-2); }
  .k.eq { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); font-weight: 700; }
  .hist { border-top: 1px solid var(--line); padding: 6px 10px 8px; max-height: 180px; overflow: auto; }
  .hist summary { cursor: pointer; color: var(--muted); font-size: 12.5px; }
  .hist ul { list-style: none; margin: 4px 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .hist li button { all: unset; cursor: pointer; display: block; width: 100%; text-align: right; padding: 2px 4px; border-radius: 6px; overflow-wrap: anywhere; }
  .hist li button:hover { background: var(--panel-2); }
</style>
