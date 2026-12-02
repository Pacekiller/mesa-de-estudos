<script lang="ts">
  import { untrack } from 'svelte';
  import { savePrefs, session } from '../core/session.svelte';
  import GlobalPanel from './GlobalPanel.svelte';
  import { closeBib, globalUi, viewArea } from './global.svelte';

  /**
   * Bibliografia global (0.7.0): um painel único da conta, por cima de qualquer mesa. As
   * referências continuam na coleção refs; a vista (colunas, ordem e grupo) vai para as
   * preferências da conta, e posição e tamanho do painel ficam neste dispositivo.
   */
  const KEY = 'mesa:bib:vista';
  const DEF = { cols: ['file', 'author', 'title', 'year', 'venue', 'progress'], sort: { key: 'added', dir: -1 as 1 | -1 }, group: '' };
  type View = typeof DEF & { sel: string };

  function load(): View {
    let v: unknown = session.user?.prefs?.bib;
    if (!v) {
      try {
        v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      } catch {}
    }
    const o = (v && typeof v === 'object' ? v : {}) as Partial<View>;
    return {
      cols: Array.isArray(o.cols) && o.cols.every((c) => typeof c === 'string') ? o.cols : DEF.cols,
      sort: o.sort && typeof o.sort.key === 'string' && (o.sort.dir === 1 || o.sort.dir === -1) ? o.sort : DEF.sort,
      group: typeof o.group === 'string' ? o.group : '',
      sel: ''
    };
  }

  const view = $state<View>(load());
  let width = $state(0);
  const mod = import('../bib/Bibliography.svelte');

  // Guarda a vista (sem a seleção) um pouco depois da última mudança.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let first = true;
  $effect(() => {
    const snap = JSON.stringify({ cols: view.cols, sort: view.sort, group: view.group });
    if (first) {
      first = false;
      return;
    }
    clearTimeout(timer);
    timer = setTimeout(() => untrack(() => persist(snap)), 600);
  });
  function persist(snap: string) {
    try {
      localStorage.setItem(KEY, snap);
    } catch {}
    if (session.user) void savePrefs({ bib: JSON.parse(snap) }).catch(() => {});
  }

  // Referência pedida em destaque (menção ref@): seleciona ao abrir.
  $effect(() => {
    if (globalUi.bibFocus) {
      view.sel = globalUi.bibFocus;
      globalUi.bibFocus = '';
    }
  });

  const initial = () => {
    const a = viewArea();
    const w = Math.min(1000, a.w - 48);
    const h = Math.min(600, a.h - 48);
    return { x: Math.max(16, (a.w - w) / 2), y: a.y + 24, w, h };
  };
</script>

<GlobalPanel key="bib" title="Bibliografia" icon="book" min={{ w: 520, h: 320 }} {initial} bind:width onclose={closeBib}>
  {#await mod}
    <p class="muted" style="padding:12px">Abrindo a bibliografia…</p>
  {:then m}
    <div class="bib-host"><m.default data={view} widget={{ w: width }} /></div>
  {:catch}
    <p style="padding:12px">Não foi possível carregar a bibliografia. Recarregue a página.</p>
  {/await}
</GlobalPanel>

<style>
  .bib-host { height: 100%; display: flex; flex-direction: column; }
</style>
