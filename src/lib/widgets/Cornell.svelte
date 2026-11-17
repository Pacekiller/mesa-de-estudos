<script lang="ts">
  // Método Cornell: anotações à direita, perguntas e palavras-chave à esquerda, resumo embaixo.
  import { mentionable } from '../core/mentions.svelte';
  type Data = { topic: string; cues: string; notes: string; summary: string };
  let { data }: { data: Data } = $props();
  const field = (k: keyof Data) => ({ get: () => data[k], set: (v: string) => (data[k] = v) });
</script>

<div class="cn">
  <input class="cn-topic" type="text" placeholder="Tema e data da aula" aria-label="Tema" use:mentionable={field('topic')} />
  <div class="cn-main">
    <label class="cn-cues"><span>Perguntas e palavras-chave</span><textarea use:mentionable={field('cues')} placeholder="Depois da aula: o que perguntaria sobre cada trecho?"></textarea></label>
    <label class="cn-notes"><span>Anotações</span><textarea use:mentionable={field('notes')} placeholder="Durante a aula: ideias, fatos, exemplos."></textarea></label>
  </div>
  <label class="cn-sum"><span>Resumo</span><textarea use:mentionable={field('summary')} placeholder="Em duas ou três frases, com as suas palavras."></textarea></label>
</div>
