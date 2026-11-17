<script lang="ts">
  import { onMount } from 'svelte';
  import type { Change } from 'diff';
  import type { Choice, Plan } from '../core/importer';
  import type { WidgetRec } from '../core/types';
  import { getDef } from '../core/registry.svelte';
  import { deskName } from '../core/desks.svelte';
  import { expandMentions } from '../core/mentions.svelte';
  import { htmlToText, sanitize } from '../rich/convert';

  /**
   * Revisão dos conflitos da importação: o atual e o importado lado a lado, com as diferenças
   * marcadas (jsdiff, por palavra). Em cada um: manter o atual, usar o importado ou os dois.
   */
  let { plan, onapply, oncancel }: { plan: Plan; onapply: () => void; oncancel: () => void } = $props();

  let diff = $state<typeof import('diff') | null>(null);
  onMount(() => {
    void import('diff').then((m) => (diff = m));
  });

  function textOf(w: WidgetRec): string {
    const def = getDef(w.type);
    let t = '';
    try {
      t = def?.toHtml ? htmlToText(sanitize(expandMentions(def.toHtml(w.data) ?? ''))) : '';
    } catch {}
    return (t.trim() || JSON.stringify(w.data, null, 1)).slice(0, 20000);
  }

  const parts = (i: number): Change[] => {
    const c = plan.conflicts[i];
    const a = textOf(c.cur);
    const b = textOf(c.imp);
    return diff ? diff.diffWordsWithSpace(a, b) : [{ value: a, removed: true, added: false, count: 1 }, { value: b, added: true, removed: false, count: 1 }];
  };
  const when = (ms: number) => (ms ? new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
  const setAll = (c: Choice) => plan.conflicts.forEach((x) => (x.choice = c));
  const LABEL: Record<Choice, string> = { cur: 'Manter o atual', imp: 'Usar o importado', both: 'Manter os dois' };
</script>

<div class="mr">
  <h2>Revisar a importação</h2>
  <p>
    {plan.add.length} widget{plan.add.length === 1 ? '' : 's'} novo{plan.add.length === 1 ? '' : 's'} entra{plan.add.length === 1 ? '' : 'm'} direto{plan.same ? `, ${plan.same} já ${plan.same === 1 ? 'estava igual' : 'estavam iguais'}` : ''}{plan.newDesks.length ? ` e ${plan.newDesks.length} mesa${plan.newDesks.length > 1 ? 's' : ''} nova${plan.newDesks.length > 1 ? 's' : ''}` : ''}.
    {plan.conflicts.length === 1 ? 'Este precisa' : `Estes ${plan.conflicts.length} precisam`} de uma escolha:
  </p>
  <div class="row mr-all">
    <span>Para todos:</span>
    {#each ['cur', 'imp', 'both'] as const as c (c)}<button class="btn" type="button" onclick={() => setAll(c)}>{LABEL[c]}</button>{/each}
  </div>
  <ol class="mr-list">
    {#each plan.conflicts as c, i (i)}
      {@const ps = parts(i)}
      <li>
        <div class="mr-head">
          <b>{getDef(c.cur.type)?.name ?? c.cur.type} · “{c.cur.title}”</b>
          <small>{c.reason === 'same-id' ? 'o mesmo widget, em outra versão' : 'outro widget com o mesmo tipo e título'}</small>
        </div>
        <div class="mr-cols">
          <div class="mr-col">
            <div class="mr-cap">Atual · mesa “{deskName(c.cur.desk)}” · {when(c.cur.updatedAt)}</div>
            <pre class="mr-text">{#each ps as p, j (j)}{#if !p.added}<span class:del={p.removed}>{p.value}</span>{/if}{/each}</pre>
          </div>
          <div class="mr-col">
            <div class="mr-cap">Importado{c.imp.title !== c.cur.title ? ` (“${c.imp.title}”)` : ''} · {when(c.imp.updatedAt)}</div>
            <pre class="mr-text">{#each ps as p, j (j)}{#if !p.removed}<span class:ins={p.added}>{p.value}</span>{/if}{/each}</pre>
          </div>
        </div>
        <div class="row mr-pick" role="radiogroup" aria-label="O que fazer com “{c.cur.title}”">
          {#each ['cur', 'imp', 'both'] as const as k (k)}
            <label><input type="radio" name="mr-{i}" value={k} bind:group={c.choice} /> {LABEL[k]}</label>
          {/each}
        </div>
      </li>
    {/each}
  </ol>
  <div class="row" style="justify-content:flex-end">
    <button class="btn" type="button" onclick={oncancel}>Cancelar a importação</button>
    <button class="btn pri" type="button" onclick={onapply}>Importar</button>
  </div>
</div>
