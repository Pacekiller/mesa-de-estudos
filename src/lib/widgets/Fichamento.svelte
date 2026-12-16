<script lang="ts">
  // Fichamento de livros, capítulos, artigos, teses e documentos on-line pelas normas da ABNT
  // (0.8.3). Nasceu como a extensão "Fichamento ABNT" do kit; as regras estão em
  // src/lib/fichamento/regras.ts e a montagem da ficha em ficha.ts.
  import * as R from '../fichamento/regras';
  import { blocos, corpoCitacao, fichaHtml, fichaTexto, isLonga, novaCitacao, TIPOS_FICHA, type Ficha } from '../fichamento/ficha';
  import { parseBibtex, authorsShort } from '../bib/bibtex';
  import { refs } from '../core/account.svelte';
  import { copyRich } from '../core/clipboard';
  import { toast } from '../ui/dialogs.svelte';

  let { data: d, readonly = false }: { data: Ficha; readonly?: boolean } = $props();

  const ABAS = [
    ['obra', 'Obra'],
    ['resumo', 'Resumo'],
    ['citacoes', 'Citações'],
    ['analise', 'Análise'],
    ['ficha', 'Ficha']
  ] as const;

  /* ---------------------------------------------------------------- obra */
  const ref = $derived(R.referencia(d.tipo, d.obra, d.etAl));
  const falta = $derived(R.faltando(d.tipo, d.obra));
  const semAutor = $derived(!d.obra.autores.some((p) => p.sobrenome?.trim()));
  const muitos = $derived(d.obra.autores.filter((p) => p.sobrenome?.trim()).length > 3);

  function addPessoa(lista: 'autores' | 'orgs') {
    d.obra[lista] = [...(d.obra[lista] ?? []), { sobrenome: '', nome: '' }];
  }
  function delPessoa(lista: 'autores' | 'orgs', i: number) {
    d.obra[lista].splice(i, 1);
  }

  function preencher(type: string, fields: Record<string, string>) {
    const r = R.obraDeBib(type, fields);
    d.tipo = r.tipo;
    const autores = r.obra.autores?.length ? r.obra.autores : [{ sobrenome: '', nome: '' }];
    d.obra = { ...d.obra, ...r.obra, autores, orgs: r.obra.orgs ?? d.obra.orgs ?? [] };
    painel = '';
  }

  // "Da Bibliografia" e "Colar BibTeX" abrem um painel por vez.
  let painel = $state<'' | 'bib' | 'bibtex'>('');
  let bibTexto = $state('');
  let bibErro = $state('');
  function importarBib() {
    const p = parseBibtex(bibTexto);
    const e = p.entries[0];
    if (!e) {
      bibErro = p.errors[0] ?? 'Não reconheci uma entrada BibTeX (@tipo{chave, campo = {valor}, …}).';
      return;
    }
    preencher(e.type, e.fields);
    bibTexto = '';
    bibErro = '';
  }
  let busca = $state('');
  const achadas = $derived.by(() => {
    if (painel !== 'bib') return [];
    const q = busca.trim().toLowerCase();
    return refs.list
      .filter((r) => !q || `${r.fields.title ?? ''} ${r.fields.author ?? ''} ${r.fields.editor ?? ''} ${r.fields.year ?? ''} ${r.citekey}`.toLowerCase().includes(q))
      .sort((a, b) => (a.fields.title ?? '').localeCompare(b.fields.title ?? ''))
      .slice(0, 30);
  });

  /* --------------------------------------------------------------- resumo */
  const palavras = $derived(R.contaPalavras(d.resumo.texto));
  const faixa = $derived(R.EXTENSAO[d.resumo.ext] ?? R.EXTENSAO.artigo);
  const estado = $derived(!palavras ? '' : palavras < faixa.min ? 'curto' : palavras > faixa.max ? 'longo' : 'ok');
  const kw = $derived(R.palavrasChave(d.resumo.chaves));

  /* ------------------------------------------------------------- citações */
  let nova = $state(novaCitacao());
  let editando = $state(-1);
  let apagar = $state(-1);
  let filtro = $state('');
  let erroCit = $state('');
  const novaLonga = $derived(isLonga(nova));
  const visiveis = $derived(
    d.citacoes
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => !filtro.trim() || `${c.texto} ${c.comentario} ${c.pag}`.toLowerCase().includes(filtro.trim().toLowerCase()))
  );

  function salvarCit() {
    if (!nova.texto.trim()) {
      erroCit = 'Escreva o trecho.';
      return;
    }
    if (nova.tipo === 'direta' && !nova.pag.trim()) {
      erroCit = 'Citação direta exige a página (NBR 10520:2023).';
      return;
    }
    erroCit = '';
    const c = $state.snapshot(nova);
    if (editando >= 0) d.citacoes[editando] = c;
    else d.citacoes.push(c);
    nova = novaCitacao();
    editando = -1;
  }
  function editar(i: number) {
    nova = { ...novaCitacao(), ...$state.snapshot(d.citacoes[i]) };
    editando = i;
    apagar = -1;
    erroCit = '';
  }
  function cancelar() {
    nova = novaCitacao();
    editando = -1;
    erroCit = '';
  }
  function mover(i: number, dir: number) {
    const j = i + dir;
    if (j < 0 || j >= d.citacoes.length) return;
    const [c] = d.citacoes.splice(i, 1);
    d.citacoes.splice(j, 0, c);
    if (editando === i) editando = j;
  }
  function remover(i: number) {
    d.citacoes.splice(i, 1);
    apagar = -1;
    if (editando === i) cancelar();
    else if (editando > i) editando--;
  }

  /* ---------------------------------------------------------------- ficha */
  const ficha = $derived(blocos(d));
  async function copiarFicha() {
    toast((await copyRich(fichaHtml(ficha), fichaTexto(ficha))) ? 'Ficha copiada.' : 'Não consegui copiar.');
  }
  async function copiarRef() {
    toast((await copyRich(R.html(ref), R.texto(ref))) ? 'Referência copiada.' : 'Não consegui copiar.');
  }
</script>

{#snippet pessoas(lista: 'autores' | 'orgs', rotulo: string)}
  {#each d.obra[lista] ?? [] as p, i}
    <div class="fi-pessoa">
      <input bind:value={p.sobrenome} placeholder={p.inst ? 'Nome da entidade' : 'Sobrenome'} aria-label="{rotulo} {i + 1}: {p.inst ? 'entidade' : 'sobrenome'}" />
      {#if !p.inst}
        <input bind:value={p.nome} placeholder="Prenome" aria-label="{rotulo} {i + 1}: prenome" />
      {/if}
      <label class="fi-mini" title="Autor-entidade: instituição, órgão, empresa ou evento"><input type="checkbox" bind:checked={p.inst} /> entidade</label>
      <button type="button" class="fi-x" onclick={() => delPessoa(lista, i)} aria-label="Remover {rotulo} {i + 1}">×</button>
    </div>
  {/each}
  <button type="button" class="fi-link" onclick={() => addPessoa(lista)}>+ {rotulo}</button>
{/snippet}

{#snippet campo(chave: string, rotulo: string, dica = '', largo = false)}
  <label class="fi-campo" class:fi-largo={largo}>
    <span>{rotulo}</span>
    <input bind:value={d.obra[chave]} placeholder={dica} />
  </label>
{/snippet}

<div class="fi">
  <div class="fi-abas" role="tablist" data-pdf="skip">
    {#each ABAS as [id, nome]}
      <button type="button" role="tab" aria-selected={d.aba === id} class:fi-ativo={d.aba === id} onclick={() => (d.aba = id)}>
        {nome}{#if id === 'citacoes' && d.citacoes.length}<small>{d.citacoes.length}</small>{/if}
      </button>
    {/each}
  </div>

  <div class="fi-corpo" data-pdf="skip">
    {#if d.aba === 'ficha'}
      <div class="fi-topo">
        <label class="fi-mini"><input type="checkbox" bind:checked={d.mostrar.resumo} disabled={readonly} /> resumo</label>
        <label class="fi-mini"><input type="checkbox" bind:checked={d.mostrar.citacoes} disabled={readonly} /> citações</label>
        <label class="fi-mini"><input type="checkbox" bind:checked={d.mostrar.analise} disabled={readonly} /> análise</label>
        <span class="fi-espaco"></span>
        <button type="button" class="btn pri" onclick={copiarFicha}>Copiar ficha</button>
      </div>
      <article class="fi-ficha">
        {#each ficha as b}
          {#if b.k === 'h'}<h3>{b.t}</h3>
          {:else if b.k === 'kv'}<p><b>{b.r}:</b> {b.t}</p>
          {:else}<p class:fi-bloco={b.recuo} class:fi-menor={b.menor}>{#each b.runs as r}{#if r.b}<b>{r.t}</b>{:else}{r.t}{/if}{/each}</p>{/if}
        {/each}
      </article>
      <p class="fi-dica">A ficha copiada mantém o negrito ao colar no Caderno ou num editor de texto. Na exportação do widget em PDF, sai a ficha completa.</p>
    {:else}
      <fieldset class="fi-ro" disabled={readonly}>
        {#if d.aba === 'obra'}
          <div class="fi-topo">
            <select bind:value={d.tipo} aria-label="Tipo de obra">
              {#each Object.entries(R.TIPOS) as [k, v]}<option value={k}>{v}</option>{/each}
            </select>
            <button type="button" class="btn" aria-pressed={painel === 'bib'} onclick={() => (painel = painel === 'bib' ? '' : 'bib')}>Da Bibliografia</button>
            <button type="button" class="btn" aria-pressed={painel === 'bibtex'} onclick={() => (painel = painel === 'bibtex' ? '' : 'bibtex')}>BibTeX</button>
          </div>

          {#if painel === 'bib'}
            <div class="fi-caixa">
              <input bind:value={busca} placeholder="Buscar por título, autor ou ano…" aria-label="Buscar na Bibliografia" />
              <ul class="fi-refs">
                {#each achadas as r (r.id)}
                  <li><button type="button" onclick={() => preencher(r.type, r.fields)}>
                    <b>{r.fields.title || r.citekey}</b>
                    <span>{[authorsShort(r.fields.author || r.fields.editor || ''), r.fields.year].filter(Boolean).join(', ')}</span>
                  </button></li>
                {:else}
                  <li class="fi-vazio">{refs.list.length ? 'Nada encontrado.' : 'A Bibliografia está vazia.'}</li>
                {/each}
              </ul>
            </div>
          {:else if painel === 'bibtex'}
            <div class="fi-caixa">
              <textarea bind:value={bibTexto} rows="5" placeholder={'@book{chave,\n  author = {Sobrenome, Nome},\n  title = {Título},\n  …\n}'}></textarea>
              {#if bibErro}<p class="fi-erro">{bibErro}</p>{/if}
              <button type="button" class="btn pri" onclick={importarBib}>Preencher campos</button>
            </div>
          {/if}

          <fieldset class="fi-grupo">
            <legend>{d.tipo === 'capitulo' ? 'Autoria do capítulo' : 'Autoria'}</legend>
            {@render pessoas('autores', 'autor')}
            {#if semAutor}<p class="fi-dica">Sem autor, a referência começa pelo título (primeira palavra em maiúsculas).</p>{/if}
            {#if muitos}<label class="fi-mini"><input type="checkbox" bind:checked={d.etAl} /> Abreviar 4 ou mais autores com “et al.”</label>{/if}
          </fieldset>

          <fieldset class="fi-grupo fi-grade">
            <legend>Dados da obra</legend>
            {@render campo('titulo', d.tipo === 'capitulo' ? 'Título do capítulo' : 'Título', '', true)}
            {@render campo('subtitulo', 'Subtítulo', '', true)}
            {#if d.tipo === 'capitulo'}
              <div class="fi-largo fi-sub">
                <span class="fi-rot">Responsável pelo livro (In:)</span>
                {@render pessoas('orgs', 'organizador')}
                <label class="fi-mini">Função:
                  <select bind:value={d.obra.orgTipo}>
                    <option value="org.">org.</option><option value="ed.">ed.</option><option value="coord.">coord.</option><option value="comp.">comp.</option>
                  </select>
                </label>
                {#if !d.obra.orgs?.length}<p class="fi-dica">Sem organizador, repete-se a autoria do capítulo depois do “In:”.</p>{/if}
              </div>
              {@render campo('livroTitulo', 'Título do livro', '', true)}
              {@render campo('livroSub', 'Subtítulo do livro', '', true)}
            {/if}
            {#if d.tipo === 'artigo'}
              {@render campo('periodico', 'Título do periódico', 'Revista…', true)}
              {@render campo('local', 'Local de publicação', 'São Paulo')}
              {@render campo('volume', 'Volume', '25')}
              {@render campo('numero', 'Número (fascículo)', '3')}
              {@render campo('mes', 'Mês', 'jul.')}
              {@render campo('ano', 'Ano', '2020')}
              {@render campo('pagIni', 'Página inicial', '45')}
              {@render campo('pagFim', 'Página final', '67')}
              {@render campo('eloc', 'e-localização', 'e20231 (sem páginas)')}
            {:else if d.tipo === 'tese'}
              {@render campo('ano', 'Ano de depósito', '2019')}
              {@render campo('folhas', 'Número de folhas', '180')}
              {@render campo('grau', 'Tipo de trabalho', 'Tese (Doutorado em Educação)', true)}
              {@render campo('instituicao', 'Instituição', 'Faculdade de Educação, Universidade…', true)}
              {@render campo('local', 'Local', 'São Paulo')}
              {@render campo('defesa', 'Ano da defesa', 'se diferente')}
            {:else}
              {#if d.tipo !== 'online'}{@render campo('edicao', 'Edição', '2 (a 1.ª não entra)')}{/if}
              {@render campo('local', 'Local', 'São Paulo')}
              {@render campo('editora', 'Editora', 'Atlas')}
              {@render campo('ano', 'Ano', '2017')}
              {#if d.tipo === 'livro'}
                {@render campo('folhas', 'Total de páginas', '346 (opcional)')}
                {@render campo('serie', 'Série ou coleção', 'opcional')}
              {/if}
              {#if d.tipo === 'capitulo'}
                {@render campo('pagIni', 'Página inicial', '9')}
                {@render campo('pagFim', 'Página final', '29')}
              {/if}
            {/if}
            {@render campo('doi', 'DOI', '10.xxxx/…')}
            {@render campo('url', 'Endereço (URL)', 'https://…')}
            {#if d.obra.url?.trim()}
              <label class="fi-campo"><span>Acesso em</span><input type="date" bind:value={d.obra.acesso} /></label>
            {/if}
            <label class="fi-campo" title="Obras do mesmo autor no mesmo ano: 2020a, 2020b">
              <span>Letra do ano</span><input bind:value={d.letra} maxlength="2" placeholder="a, b… (opcional)" />
            </label>
          </fieldset>

          <section class="fi-previa">
            <div class="fi-cab"><h4>Referência <small>NBR 6023:2025</small></h4><span class="fi-espaco"></span><button type="button" class="fi-link" onclick={copiarRef}>Copiar</button></div>
            <p class="fi-ref">{#each ref as r}{#if r.b}<b>{r.t}</b>{:else}{r.t}{/if}{/each}</p>
            {#if falta.length}<p class="fi-aviso">Falta: {falta.join(', ')}.</p>{/if}
            <h4>Chamada <small>NBR 10520:2023</small></h4>
            <p class="fi-cham"><code>{R.chamada(d.obra, {}, d.letra, d.etAl)}</code> <span>ou</span> <code>{R.autoriaNarr(d.obra, d.etAl)} ({R.anoCham(d.obra, d.letra)})</code></p>
          </section>
        {:else if d.aba === 'resumo'}
          <label class="fi-campo">
            <span>Extensão recomendada (NBR 6028:2021)</span>
            <select bind:value={d.resumo.ext}>
              {#each Object.entries(R.EXTENSAO) as [k, v]}<option value={k}>{v.rot}</option>{/each}
            </select>
          </label>
          <textarea class="fi-grande" bind:value={d.resumo.texto} rows="10" aria-label="Resumo" placeholder="Resumo da obra: objetivo, método, resultados e conclusões, em parágrafo único, com verbos na terceira pessoa."></textarea>
          <p class="fi-contador fi-{estado}">
            {palavras} {palavras === 1 ? 'palavra' : 'palavras'}{estado === 'curto' ? ` · abaixo de ${faixa.min}` : estado === 'longo' ? ` · acima de ${faixa.max}` : estado === 'ok' ? ' · dentro da faixa' : ''}
          </p>
          <label class="fi-campo">
            <span>Palavras-chave</span>
            <input bind:value={d.resumo.chaves} placeholder="separe por ponto e vírgula ou vírgula" />
          </label>
          {#if kw}<p class="fi-kw"><b>Palavras-chave:</b>{kw.slice(15)}</p>{/if}
          <p class="fi-dica">A norma pede iniciais minúsculas nas palavras-chave, exceto nomes próprios e científicos. Na ficha, o resumo vem depois da referência da obra.</p>
        {:else if d.aba === 'citacoes'}
          <div class="fi-caixa">
            <div class="fi-seg" role="radiogroup" aria-label="Tipo de citação">
              <button type="button" role="radio" aria-checked={nova.tipo === 'direta'} class:fi-ativo={nova.tipo === 'direta'} onclick={() => (nova.tipo = 'direta')}>Direta (transcrição)</button>
              <button type="button" role="radio" aria-checked={nova.tipo === 'indireta'} class:fi-ativo={nova.tipo === 'indireta'} onclick={() => (nova.tipo = 'indireta')}>Indireta (paráfrase)</button>
            </div>
            <textarea bind:value={nova.texto} rows="4" aria-label="Trecho" placeholder={nova.tipo === 'direta' ? 'Trecho copiado exatamente como no original. Supressões: [...]. Acréscimos seus: [entre colchetes].' : 'O que o autor diz, com suas palavras.'}></textarea>
            <div class="fi-linha">
              <label class="fi-campo"><span>Página{nova.tipo === 'direta' ? ' *' : ''}</span><input bind:value={nova.pag} placeholder="15 ou 15-16" /></label>
              <label class="fi-campo"><span>Citação de citação (apud)</span><input bind:value={nova.apud} placeholder="Freire, 1970" /></label>
            </div>
            {#if nova.tipo === 'direta'}
              <div class="fi-linha">
                <label class="fi-campo"><span>Forma</span>
                  <select bind:value={nova.forma}>
                    <option value="auto">Automática ({novaLonga ? 'longa' : 'curta'})</option>
                    <option value="curta">Curta: até 3 linhas, entre aspas</option>
                    <option value="longa">Longa: mais de 3 linhas, em bloco</option>
                  </select>
                </label>
                <div class="fi-checks">
                  <label class="fi-mini"><input type="checkbox" bind:checked={nova.grifo} /> grifo nosso</label>
                  <label class="fi-mini"><input type="checkbox" bind:checked={nova.traducao} /> tradução nossa</label>
                </div>
              </div>
            {/if}
            <textarea bind:value={nova.comentario} rows="2" aria-label="Comentário" placeholder="Seu comentário sobre o trecho (opcional)"></textarea>
            {#if erroCit}<p class="fi-erro">{erroCit}</p>{/if}
            <div class="fi-acoes">
              {#if editando >= 0}<button type="button" class="btn" onclick={cancelar}>Cancelar</button>{/if}
              <button type="button" class="btn pri" onclick={salvarCit}>{editando >= 0 ? 'Salvar alteração' : 'Adicionar citação'}</button>
            </div>
          </div>

          {#if d.citacoes.length > 4}<input bind:value={filtro} placeholder="Buscar nas citações…" aria-label="Buscar nas citações" />{/if}

          <ol class="fi-cits">
            {#each visiveis as { c, i } (i)}
              <li class:fi-editando={editando === i}>
                <div class="fi-cab">
                  <span class="fi-tipo">{c.tipo === 'direta' ? (isLonga(c) ? 'direta longa' : 'direta') : 'indireta'}</span>
                  <span class="fi-espaco"></span>
                  <button type="button" class="fi-x" onclick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir">↑</button>
                  <button type="button" class="fi-x" onclick={() => mover(i, 1)} disabled={i === d.citacoes.length - 1} aria-label="Descer">↓</button>
                  <button type="button" class="fi-x" onclick={() => editar(i)} aria-label="Editar">✎</button>
                  {#if apagar === i}
                    <span class="fi-conf">Remover? <button type="button" class="fi-link fi-perigo" onclick={() => remover(i)}>Sim</button> <button type="button" class="fi-link" onclick={() => (apagar = -1)}>Não</button></span>
                  {:else}
                    <button type="button" class="fi-x" onclick={() => (apagar = i)} aria-label="Remover">×</button>
                  {/if}
                </div>
                <p class:fi-bloco={isLonga(c)}>{corpoCitacao(c)} <span class="fi-ch">{R.chamada(d.obra, c, d.letra, d.etAl)}.</span></p>
                {#if c.comentario?.trim()}<p class="fi-coment">{c.comentario}</p>{/if}
              </li>
            {:else}
              <li class="fi-vazio">{filtro ? 'Nenhuma citação encontrada.' : 'Nenhuma citação ainda.'}</li>
            {/each}
          </ol>
        {:else}
          <div class="fi-grade">
            <label class="fi-campo fi-largo"><span>Tipo de fichamento</span>
              <select bind:value={d.analise.tipoFicha}>
                {#each Object.entries(TIPOS_FICHA) as [k, v]}<option value={k}>{v}</option>{/each}
              </select>
            </label>
            <label class="fi-campo fi-largo"><span>Assunto (cabeçalho da ficha)</span><input bind:value={d.analise.assunto} placeholder="Ex.: Metodologia – pesquisa qualitativa" /></label>
            <label class="fi-campo fi-largo"><span>Ideias principais</span><textarea bind:value={d.analise.ideias} rows="4" placeholder="Tese central, argumentos, conceitos-chave."></textarea></label>
            <label class="fi-campo fi-largo"><span>Comentário crítico</span><textarea bind:value={d.analise.critica} rows="4" placeholder="Contribuições, limitações, concordâncias e discordâncias."></textarea></label>
            <label class="fi-campo fi-largo"><span>Conexões com outros textos</span><textarea bind:value={d.analise.conexoes} rows="3" placeholder="Autores que dialogam, uso no seu trabalho."></textarea></label>
            <label class="fi-campo fi-largo"><span>Localização da obra</span><input bind:value={d.analise.local} placeholder="Biblioteca, número de chamada, pasta, link…" /></label>
            <label class="fi-campo"><span>Data do fichamento</span><input type="date" bind:value={d.analise.data} /></label>
            <label class="fi-campo"><span>Fichado por</span><input bind:value={d.analise.autor} placeholder="Seu nome" /></label>
          </div>
        {/if}
      </fieldset>
    {/if}
  </div>

  <!-- Só na exportação em PDF: a ficha inteira, qualquer que seja a aba aberta. -->
  <article class="fi-ficha fi-pdf" hidden data-pdf="only">
    {#each ficha as b}
      {#if b.k === 'h'}<h3>{b.t}</h3>
      {:else if b.k === 'kv'}<p><b>{b.r}:</b> {b.t}</p>
      {:else}<p class:fi-bloco={b.recuo} class:fi-menor={b.menor}>{#each b.runs as r}{#if r.b}<b>{r.t}</b>{:else}{r.t}{/if}{/each}</p>{/if}
    {/each}
  </article>
</div>

<style>
  .fi { display: flex; flex-direction: column; height: 100%; min-height: 0; font-size: 13px; line-height: 1.4; }
  .fi-abas { display: flex; gap: 2px; padding: 0 8px; border-bottom: 1px solid var(--line); flex: none; overflow-x: auto; }
  .fi-abas button { background: none; border: 0; border-bottom: 2px solid transparent; color: var(--muted); padding: 6px 8px; font: inherit; font-weight: 600; cursor: pointer; white-space: nowrap; }
  .fi-abas button.fi-ativo { color: var(--ink); border-bottom-color: var(--accent); }
  .fi-abas small { margin-left: 4px; background: var(--panel-2); border-radius: 8px; padding: 0 5px; font-size: 10px; }
  .fi-corpo { flex: 1; min-height: 0; overflow: auto; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
  .fi-ro { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 8px; }

  .fi input:not([type='checkbox']), .fi select, .fi textarea { font: inherit; color: var(--ink); background: var(--paper); border: 1px solid var(--line); border-radius: 6px; padding: 4px 6px; min-width: 0; width: 100%; box-sizing: border-box; }
  .fi textarea { resize: vertical; line-height: 1.45; }
  .fi-grande { min-height: 150px; }
  .fi-topo { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .fi-topo select { width: auto; flex: 1; min-width: 140px; }
  .fi-espaco { flex: 1; }
  .fi-grupo { border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px 8px; margin: 0; display: flex; flex-direction: column; gap: 5px; min-width: 0; }
  .fi-grupo legend { font-size: 11px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; padding: 0 4px; }
  .fi-grade { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px 8px; }
  .fi-largo { grid-column: 1 / -1; }
  .fi-sub { display: flex; flex-direction: column; gap: 5px; padding: 6px; background: var(--panel-2); border-radius: 6px; }
  .fi-rot, .fi-campo > span { font-size: 11px; color: var(--muted); font-weight: 600; }
  .fi-campo { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .fi-pessoa { display: flex; gap: 4px; align-items: center; }
  .fi-pessoa input:not([type='checkbox']) { flex: 1; }
  .fi-mini { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--muted); white-space: nowrap; }
  .fi-mini select { width: auto; padding: 1px 4px; }
  .fi-dica { margin: 0; font-size: 11px; color: var(--muted); }
  .fi-aviso { margin: 4px 0 0; font-size: 11.5px; color: var(--warn); }
  .fi-erro { margin: 0; font-size: 11.5px; color: var(--warn); font-weight: 600; }
  .fi-caixa { display: flex; flex-direction: column; gap: 6px; padding: 8px; background: var(--panel-2); border: 1px solid var(--line); border-radius: 8px; }
  .fi-caixa > :global(.btn), .fi-acoes { align-self: flex-end; }
  .fi-acoes { display: flex; gap: 6px; }
  .fi-link { background: none; border: 0; color: var(--accent); padding: 2px 0; font: inherit; font-weight: 600; cursor: pointer; align-self: flex-start; }
  .fi-perigo { color: var(--warn); }
  .fi-x { background: none; border: 0; color: var(--muted); padding: 2px 6px; border-radius: 5px; font: inherit; cursor: pointer; }
  .fi-x:hover:not(:disabled) { color: var(--ink); background: var(--panel-2); }
  .fi-x:disabled { opacity: 0.35; cursor: default; }

  .fi-refs { list-style: none; margin: 0; padding: 0; max-height: 220px; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
  .fi-refs button { width: 100%; text-align: left; background: var(--paper); border: 1px solid var(--line); border-radius: 6px; padding: 4px 8px; cursor: pointer; font: inherit; color: var(--ink); display: flex; flex-direction: column; }
  .fi-refs button:hover { border-color: var(--accent); }
  .fi-refs span { font-size: 11px; color: var(--muted); }

  .fi-previa { background: var(--panel-2); border-radius: 8px; padding: 8px 10px; }
  .fi-previa h4 { margin: 0 0 3px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
  .fi-previa h4 small { text-transform: none; letter-spacing: 0; font-weight: 400; }
  .fi-ref { margin: 0 0 8px; overflow-wrap: anywhere; user-select: text; }
  .fi-cham { margin: 0; display: flex; flex-wrap: wrap; gap: 4px; align-items: baseline; }
  .fi-cham span { color: var(--muted); font-size: 11px; }
  .fi-cham code { font: inherit; background: var(--paper); border: 1px solid var(--line); border-radius: 4px; padding: 0 5px; user-select: all; }

  .fi-contador { margin: 0; font-size: 11.5px; color: var(--muted); }
  .fi-contador.fi-ok { color: var(--ok); }
  .fi-contador.fi-curto, .fi-contador.fi-longo { color: var(--warn); }
  .fi-kw { margin: 0; }

  .fi-seg { display: flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
  .fi-seg button { flex: 1; background: var(--paper); color: var(--muted); border: 0; padding: 5px; font: inherit; font-weight: 600; cursor: pointer; }
  .fi-seg button.fi-ativo { background: var(--accent); color: var(--accent-ink); }
  .fi-linha { display: flex; gap: 8px; align-items: flex-end; }
  .fi-linha > * { flex: 1; }
  .fi-checks { display: flex; flex-direction: column; gap: 2px; flex: none; }
  .fi-cits { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .fi-cits li { border: 1px solid var(--line); border-radius: 8px; padding: 5px 8px 7px; background: var(--paper); }
  .fi-cits li.fi-editando { outline: 2px solid var(--accent); }
  .fi-vazio { color: var(--muted); text-align: center; border-style: dashed !important; background: none !important; padding: 6px; font-size: 12px; }
  .fi-cits p { margin: 2px 0 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  .fi-cits p.fi-bloco { margin-left: 24px; font-size: 12px; }
  .fi-cab { display: flex; align-items: center; gap: 2px; }
  .fi-tipo { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); font-weight: 700; }
  .fi-conf { font-size: 11.5px; display: inline-flex; gap: 4px; align-items: center; }
  .fi-ch { color: var(--muted); white-space: nowrap; }
  .fi-coment { color: var(--muted); font-style: italic; font-size: 12px; }

  .fi-ficha { background: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 10px 14px; overflow-wrap: anywhere; user-select: text; }
  .fi-ficha h3 { margin: 12px 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); border-bottom: 1px solid var(--line); padding-bottom: 2px; font-family: inherit; }
  .fi-ficha h3:first-child { margin-top: 0; }
  .fi-ficha p { margin: 0 0 6px; white-space: pre-wrap; }
  .fi-ficha p.fi-bloco { margin-left: 4em; }
  .fi-ficha p.fi-menor { font-size: 12px; }
  .fi-pdf { border: 0; border-radius: 0; margin: 4px 8px; }
</style>
