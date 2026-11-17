<script lang="ts">
  // Método Cornell: anotações à direita, perguntas e palavras-chave à esquerda, resumo embaixo.
  let { data }: { data: { topic: string; cues: string; notes: string; summary: string } } = $props();
</script>

<div class="cn">
  <input class="cn-topic" type="text" placeholder="Tema e data da aula" aria-label="Tema" bind:value={data.topic} />
  <div class="cn-main">
    <label class="cn-cues"><span>Perguntas e palavras-chave</span><textarea bind:value={data.cues} placeholder="Depois da aula: o que perguntaria sobre cada trecho?"></textarea></label>
    <label class="cn-notes"><span>Anotações</span><textarea bind:value={data.notes} placeholder="Durante a aula: ideias, fatos, exemplos."></textarea></label>
  </div>
  <label class="cn-sum"><span>Resumo</span><textarea bind:value={data.summary} placeholder="Em duas ou três frases, com as suas palavras."></textarea></label>
</div>
