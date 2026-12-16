// Testes das regras do widget Fichamento ABNT (0.8.3). Uso: npm run test:ficha (Node 22.6+).
import * as R from '../src/lib/fichamento/regras.ts';
import { blocos, corpoCitacao, fichaHtml, fichaTexto, normaliza, novaCitacao } from '../src/lib/fichamento/ficha.ts';
import { parseBibtex } from '../src/lib/bib/bibtex.ts';
let ok = true;
const eq = (n: string, a: unknown, b: unknown) => { const g = JSON.stringify(a) === JSON.stringify(b); console.log((g ? 'ok    ' : 'FALHA ') + n + (g ? '' : `\n   obtido:   ${JSON.stringify(a)}\n   esperado: ${JSON.stringify(b)}`)); if (!g) ok = false; };
const p = (sobrenome: string, nome = '', inst = false): R.Pessoa => ({ sobrenome, nome, ...(inst ? { inst } : {}) });
const obra = (x: Record<string, any>): R.Obra => ({ autores: [], orgs: [], orgTipo: 'org.', ...x });
const ref = (t: R.TipoObra, o: R.Obra, etAl = true) => R.texto(R.referencia(t, o, etAl));

const L = obra({ autores: [p('Lakatos', 'Eva Maria'), p('MARCONI', 'Marina de Andrade')], titulo: 'Fundamentos de metodologia científica', edicao: '8', local: 'São Paulo', editora: 'Atlas', ano: '2017', folhas: '346' });
eq('livro', ref('livro', L), 'LAKATOS, Eva Maria; MARCONI, Marina de Andrade. Fundamentos de metodologia científica. 8. ed. São Paulo: Atlas, 2017. 346 p.');
eq('título em negrito', R.referencia('livro', L).filter((r) => r.b).map((r) => r.t), ['Fundamentos de metodologia científica']);
eq('chamada sem caixa alta', R.chamada(L, { pag: '45' }), '(Lakatos; Marconi, 2017, p. 45)');
eq('forma narrativa', R.autoriaNarr(L), 'Lakatos e Marconi');
eq('1.ª edição não entra', ref('livro', obra({ autores: [p('Silva', 'A.')], titulo: 'T', edicao: '1', local: 'X', editora: 'Y', ano: '2000' })), 'SILVA, A. T. X: Y, 2000.');
eq('sem local e editora', ref('livro', obra({ autores: [p('Silva', 'A.')], titulo: 'T', ano: '2000' })), 'SILVA, A. T. [S. l.: s. n.], 2000.');

const C = obra({ autores: [p('Souza', 'Maria de')], titulo: 'A pesquisa qualitativa', orgs: [p('Minayo', 'Maria Cecília de Souza')], livroTitulo: 'Pesquisa social', livroSub: 'teoria, método e criatividade', local: 'Petrópolis', editora: 'Vozes', ano: '2009', pagIni: '9', pagFim: '29' });
eq('capítulo', ref('capitulo', C), 'SOUZA, Maria de. A pesquisa qualitativa. In: MINAYO, Maria Cecília de Souza (org.). Pesquisa social: teoria, método e criatividade. Petrópolis: Vozes, 2009. p. 9-29.');
eq('capítulo: livro em negrito', R.referencia('capitulo', C).filter((r) => r.b).map((r) => r.t), ['Pesquisa social']);
eq('capítulo sem organizador repete o autor', ref('capitulo', { ...C, orgs: [] }).includes('In: SOUZA, Maria de. Pesquisa'), true);

const A = obra({ autores: [p('Silva', 'Ana'), p('Assis Neto', 'Mário'), p('Lima', 'B.'), p('Costa', 'C.')], titulo: 'Leitura e escrita', subtitulo: 'um estudo', periodico: 'Revista Brasileira de Educação', local: 'Rio de Janeiro', volume: '25', numero: '3', pagIni: '1', pagFim: '20', mes: 'jul.', ano: '2020', doi: 'https://doi.org/10.1590/abc.123' });
eq('artigo, 4 autores com et al.', ref('artigo', A), 'SILVA, Ana et al. Leitura e escrita: um estudo. Revista Brasileira de Educação, Rio de Janeiro, v. 25, n. 3, p. 1-20, jul. 2020. DOI: https://doi.org/10.1590/abc.123.');
eq('artigo: periódico em negrito', R.referencia('artigo', A).filter((r) => r.b).map((r) => r.t), ['Revista Brasileira de Educação']);
eq('et al. e letra', R.chamada(A, {}, 'a'), '(Silva et al., 2020a)');
eq('sem et al.', R.chamada(A, {}, '', false), '(Silva; Assis Neto; Lima; Costa, 2020)');
eq('três autores narrativa', R.autoriaNarr(obra({ autores: [p('A'), p('B'), p('C')] })), 'A, B e C');

const T = obra({ autores: [p('SANTOS', 'João')], titulo: 'Ensino de física', ano: '2019', folhas: '180', grau: 'Tese (Doutorado em Educação)', instituicao: 'Faculdade de Educação, Universidade de São Paulo', local: 'São Paulo' });
eq('tese', ref('tese', T), 'SANTOS, João. Ensino de física. 2019. 180 f. Tese (Doutorado em Educação) – Faculdade de Educação, Universidade de São Paulo, São Paulo, 2019.');

const O = obra({ autores: [p('IBGE', '', true)], titulo: 'Censo demográfico 2022', ano: '2023', url: 'https://www.ibge.gov.br', acesso: '2024-03-05' });
eq('on-line com entidade', ref('online', O), 'IBGE. Censo demográfico 2022. 2023. Disponível em: https://www.ibge.gov.br. Acesso em: 5 mar. 2024.');
eq('entidade na chamada', R.chamada(O, {}), '(IBGE, 2023)');
eq('falta a data de acesso', R.faltando('online', { ...O, acesso: '' }), ['data de acesso']);

const N = obra({ titulo: 'Manual de redação', ano: '2010', local: 'Brasília', editora: 'Senado' });
eq('sem autor: entrada pelo título', ref('livro', N), 'MANUAL de redação. Brasília: Senado, 2010.');
eq('sem autor: chamada', R.chamada(N, {}), '(Manual [...], 2010)');
eq('sem autor: título sem negrito', R.referencia('livro', N).some((r) => r.b), false);

eq('apud e grifo', R.chamada(L, { pag: '12', grifo: true, apud: 'Freire, 1970' }), '(Freire, 1970 apud Lakatos; Marconi, 2017, p. 12, grifo nosso)');
eq('tradução nossa', R.chamada(L, { pag: '3-4', traducao: true }), '(Lakatos; Marconi, 2017, p. 3-4, tradução nossa)');
eq('direta curta', corpoCitacao({ ...novaCitacao(), texto: '"A leitura é ativa."' }), '“A leitura é ativa”');
eq('direta longa sem aspas', corpoCitacao({ ...novaCitacao(), texto: 'x '.repeat(200), forma: 'auto' }).startsWith('x'), true);
eq('indireta', corpoCitacao({ ...novaCitacao(), tipo: 'indireta', texto: 'Paráfrase.' }), 'Paráfrase');

eq('palavras-chave', R.palavrasChave('fichamento, ABNT; leitura.'), 'Palavras-chave: fichamento; ABNT; leitura.');
eq('contagem', R.contaPalavras('Um texto de cinco-palavras, ok.'), 5);

const bib = parseBibtex(String.raw`@incollection{k, author={Souza, Maria de}, editor={Minayo, Maria Cec{\'i}lia de Souza}, title={A pesquisa: um olhar}, booktitle={Pesquisa social}, publisher={Vozes}, address={Petr{\'o}polis}, year={2009}, pages={9--29}, month=jul}`).entries[0];
const ob = R.obraDeBib(bib.type, bib.fields);
eq('BibTeX → capítulo', [ob.tipo, ob.obra.titulo, ob.obra.subtitulo, ob.obra.livroTitulo, ob.obra.orgs?.[0].sobrenome, ob.obra.local, ob.obra.pagIni, ob.obra.pagFim, ob.obra.mes], ['capitulo', 'A pesquisa', 'um olhar', 'Pesquisa social', 'Minayo', 'Petrópolis', '9', '29', 'jul.']);
eq('BibTeX: entidade', R.obraDeBib('misc', { author: '{IBGE}', title: 'x', url: 'https://a' }), { tipo: 'online', obra: R.obraDeBib('misc', { author: '{IBGE}', title: 'x', url: 'https://a' }).obra });
eq('BibTeX: entidade marcada', R.obraDeBib('misc', { author: '{IBGE}' }).obra.autores, [{ sobrenome: 'IBGE', nome: '', inst: true }]);

const d = normaliza({ obra: { autores: [p('Silva', 'Ana')], titulo: 'T', ano: '2020' }, citacoes: [{ ...novaCitacao(), texto: 'Trecho', pag: '5' }], resumo: { texto: 'Um resumo.', chaves: 'a; b' } });
const B = blocos(d);
eq('ficha: seções', B.filter((b) => b.k === 'h').map((b) => (b as { t: string }).t), ['Referência (ABNT NBR 6023:2025)', 'Resumo (ABNT NBR 6028:2021)', 'Citações (ABNT NBR 10520:2023)']);
eq('ficha: HTML com negrito', fichaHtml(B).includes('<strong>T</strong>'), true);
eq('ficha: texto', fichaTexto(B).includes('“Trecho” (Silva, 2020, p. 5).'), true);
eq('normaliza dados da extensão', Object.keys(normaliza({ v: 1 })).sort(), ['aba', 'analise', 'citacoes', 'etAl', 'letra', 'mostrar', 'obra', 'resumo', 'tipo', 'v']);

console.log(ok ? '\nTudo certo.' : '\nHá falhas.');
process.exit(ok ? 0 : 1);
