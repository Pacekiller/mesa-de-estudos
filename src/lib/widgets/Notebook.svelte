<script lang="ts">
  import RichText from '../rich/RichText.svelte';
  import { legacyToHtml, sanitize } from '../rich/convert';
  import { ask } from '../ui/dialogs.svelte';

  /** `wrap: false`: sem quebra de linha automática (linhas longas rolam para o lado). */
  type Data = { html: string; v?: number; wrap?: boolean; legacy?: { html: string; at: number } };
  let { data }: { data: Data } = $props();

  let viewing = $state(false);
  const when = $derived(data.legacy ? new Date(data.legacy.at).toLocaleDateString('pt-BR') : '');

  async function restore() {
    const r = await ask(
      'Restaurar o conteúdo de antes da conversão?',
      'A folha volta a ter o texto que tinha quando passou para o editor novo. O que foi escrito depois disso se perde.',
      [['y', 'Restaurar', 'danger'], ['', 'Cancelar']]
    );
    if (r !== 'y' || !data.legacy) return;
    data.html = legacyToHtml(data.legacy.html);
    viewing = false;
  }
</script>

<div class="nb">
  {#if data.legacy}
    <div class="nb-legacy" role="status">
      <span>Esta folha passou para o editor novo em {when}. A versão anterior fica guardada por 30 dias.</span>
      <button class="btn" type="button" aria-expanded={viewing} onclick={() => (viewing = !viewing)}>{viewing ? 'Fechar a anterior' : 'Ver a anterior'}</button>
      <button class="btn" type="button" onclick={restore}>Restaurar</button>
      <button class="btn" type="button" title="Apagar a cópia da versão anterior" onclick={() => { delete data.legacy; viewing = false; }}>Dispensar</button>
    </div>
  {/if}
  {#if viewing && data.legacy}
    <div class="nb-old rich" aria-label="Versão anterior, somente leitura">{@html sanitize(data.legacy.html)}</div>
  {:else}
    <RichText html={data.html} onchange={(h) => (data.html = h)} toolbar="full" images wrap={data.wrap !== false} onwrap={(on) => (on ? delete data.wrap : (data.wrap = false))} placeholder="Comece a escrever…" label="Folha do caderno" cls="nb-rt" />
  {/if}
</div>
