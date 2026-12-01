<script lang="ts">
  import { files, fmtBytes, imageUrl, isDoc, retryUpload } from '../core/files.svelte';

  let open = $state(false);
  let thumbs = $state<Record<string, string>>({});

  const used = $derived(files.server ? files.server.data + files.server.files : 0);
  const pct = $derived(files.server?.limit ? Math.min(100, (used / files.server.limit) * 100) : 0);
  const pendBytes = $derived(files.pending.reduce((n, f) => n + f.size, 0));
  // Progresso sobre o que ainda falta: os arquivos já enviados saem da fila.
  const sendPct = $derived(files.sending && pendBytes ? Math.min(100, (files.sending.loaded / pendBytes) * 100) : 0);
  const failed = $derived(files.pending.filter((f) => f.error));

  const status = $derived.by(() => {
    const n = files.pending.length;
    if (!n) return '';
    const what = `${n} ${n === 1 ? 'arquivo' : 'arquivos'}`;
    if (failed.length === n) return `${what} não ${n === 1 ? 'subiu' : 'subiram'}`;
    if (!files.online) return `${what} esperando a rede`;
    if (files.sending) return `Enviando ${what} · ${fmtBytes(files.sending.loaded)} de ${fmtBytes(pendBytes)}`;
    return `${what} na fila`;
  });

  $effect(() => {
    if (!open) return;
    for (const f of files.pending) if (!isDoc(f.mime) && !thumbs[f.key]) void imageUrl(f.key).then((u) => u && (thumbs[f.key] = u));
  });

  function outside(ev: PointerEvent) {
    if (open && !(ev.target as HTMLElement).closest('.sbar-pop, .sbar-btn')) open = false;
  }
</script>

<svelte:document onpointerdown={outside} />

<footer class="sbar" aria-label="Espaço e envio de arquivos">
  <button class="sbar-btn" type="button" aria-expanded={open} aria-haspopup="dialog" onclick={() => (open = !open)}>
    {#if files.account}
      <span class="sbar-meter" role="img" aria-label="{Math.round(pct)}% do espaço da conta"><i style="width:{pct}%" class:full={pct > 90}></i></span>
      <span>Conta: {fmtBytes(used)}{files.server ? ` de ${fmtBytes(files.server.limit)}` : ''}</span>
    {:else}
      <span>Arquivos neste dispositivo: {fmtBytes(files.local)}</span>
    {/if}
    {#if status}
      <span class="sbar-sep" aria-hidden="true">·</span>
      <span class="sbar-up" class:warn={!files.online || failed.length}>
        {#if files.sending}<span class="sbar-meter sm" aria-hidden="true"><i style="width:{sendPct}%"></i></span>{/if}
        {status}
      </span>
    {/if}
  </button>
</footer>

{#if open}
  <div class="sbar-pop" role="dialog" aria-label="Espaço e arquivos por enviar">
    <h3>Espaço</h3>
    {#if files.account}
      <p>
        {#if files.server}
          A conta guarda {fmtBytes(used)} de {fmtBytes(files.server.limit)}: {fmtBytes(files.server.data)} em widgets e {fmtBytes(files.server.files)} em arquivos (imagens e PDFs).
        {:else}
          Sem resposta do servidor sobre o espaço da conta.
        {/if}
      </p>
      <p>Neste dispositivo: {fmtBytes(files.local)} em arquivos (originais e cópias para abrir sem rede).</p>
    {:else}
      <p>Sem conta, os arquivos ficam só neste dispositivo: {fmtBytes(files.local)}.</p>
    {/if}
    {#if files.device?.quota}
      <p class="muted">O navegador reserva até {fmtBytes(files.device.quota)} para a aplicação; {fmtBytes(files.device.usage)} em uso.</p>
    {/if}

    {#if files.account}
      <h3>Por enviar</h3>
      {#if files.pending.length}
        <ul class="sbar-list">
          {#each files.pending as f (f.key)}
            <li>
              {#if thumbs[f.key]}<img src={thumbs[f.key]} alt="" />{:else}<span class="ph">{isDoc(f.mime) ? 'PDF' : ''}</span>{/if}
              <span class="nm">
                <b>{f.name || (isDoc(f.mime) ? 'Documento PDF' : `Imagem ${f.w}×${f.h}`)}</b>
                <small>
                  {fmtBytes(f.size)} ·
                  {#if f.error}<span class="err">{f.error}</span>
                  {:else if files.sending?.key === f.key}enviando {Math.round((files.sending.loaded / (files.sending.total || 1)) * 100)}%
                  {:else if !files.online}esperando a rede
                  {:else}na fila{/if}
                </small>
              </span>
              {#if f.error}<button class="btn" type="button" onclick={() => retryUpload(f.key)}>Tentar de novo</button>{/if}
            </li>
          {/each}
        </ul>
        {#if !files.online}<p class="muted">Sem conexão. Os arquivos sobem sozinhos quando a rede voltar; até lá, ficam guardadas neste dispositivo.</p>{/if}
      {:else}
        <p class="muted">Nada por enviar: todos os arquivos estão na conta.</p>
      {/if}
    {/if}
  </div>
{/if}
