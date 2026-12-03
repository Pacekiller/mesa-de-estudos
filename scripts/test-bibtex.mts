// Testes do leitor e da escrita de BibTeX (etapa 5, fase 4). Uso: npm run test:bib (Node 22.6+).
import { parseBibtex, toBibtex, latexToUnicode, splitAuthors, authorsShort, cleanDoi, findDoi, doiUrl } from '../src/lib/bib/bibtex.ts';
import { toAbnt, toAbntList, abntNames } from '../src/lib/bib/abnt.ts';
let ok = true;
const eq = (n: string, a: unknown, b: unknown) => { const g = JSON.stringify(a) === JSON.stringify(b); console.log((g ? 'ok    ' : 'FALHA ') + n + (g ? '' : `\n   obtido:   ${JSON.stringify(a)}\n   esperado: ${JSON.stringify(b)}`)); if (!g) ok = false; };
const src = String.raw`
% comentário solto
@string{ jcp = "Journal of Computational Physics" }
@comment{ qualquer coisa {com chaves} }
@Article{Silva2020,
  author    = {Silva, Jo{\~a}o and de Souza, Maria and Fran{\c{c}}ois M{\"u}ller},
  title     = {{A} aprendizagem ativa: uma revis{\~a}o \& {an\'alise}},
  journal   = jcp # { (online)},
  year      = 2020,
  month     = mar,
  pages     = {10--25},
  doi       = {https://doi.org/10.1016/J.JCP.2020.109876.},
  url       = {https://exemplo.org/a\_b},
}
@book{Knuth1984, title="The {\TeX}book", author="Donald E. Knuth", publisher={Addison--Wesley}, year={1984}}
@inproceedings{quebrada, title = {sem fechar
@misc{ok2, title = {Depois da quebrada}, note = {\emph{importante} --- ver \url{x}} }
@online(par, title = {Com parênteses}, url = {https://a.b})
`;
const r = parseBibtex(src);
eq('lê 4 entradas válidas', r.entries.map((e) => e.citekey), ['Silva2020', 'Knuth1984', 'ok2', 'par']);
eq('relata a quebrada', r.errors.length, 1);
const s = r.entries[0];
eq('tipo em minúsculas', s.type, 'article');
eq('acentos e partícula', s.fields.author, 'Silva, João and de Souza, Maria and François Müller');
eq('título sem chaves, com &', s.fields.title, 'A aprendizagem ativa: uma revisão & análise');
eq('@string + concatenação', s.fields.journal, 'Journal of Computational Physics (online)');
eq('número e mês', [s.fields.year, s.fields.month], ['2020', '3']);
eq('travessão', s.fields.pages, '10–25');
eq('url mantém o _', s.fields.url, 'https://exemplo.org/a_b');
eq('DOI limpo', cleanDoi(s.fields.doi), '10.1016/J.JCP.2020.109876');
// 0.8.0, M2: botão "Abrir DOI"
eq('doiUrl: DOI puro', doiUrl('10.1590/S0102-311X2020000100001'), 'https://doi.org/10.1590/S0102-311X2020000100001');
eq('doiUrl: prefixo doi:', doiUrl('doi: 10.1000/xyz123'), 'https://doi.org/10.1000/xyz123');
eq('doiUrl: endereço doi.org', doiUrl('https://doi.org/10.1000/xyz123'), 'https://doi.org/10.1000/xyz123');
eq('doiUrl: endereço dx.doi.org (http)', doiUrl('http://dx.doi.org/10.1000/xyz123'), 'https://doi.org/10.1000/xyz123');
eq('doiUrl: pontuação no fim', doiUrl('10.1000/xyz123.'), 'https://doi.org/10.1000/xyz123');
eq('doiUrl: barras e parênteses do DOI', doiUrl('10.1002/(SICI)1097-4571(199806)49:8/693'), 'https://doi.org/10.1002/(SICI)1097-4571(199806)49:8/693');
eq('doiUrl: # e ? codificados', doiUrl('10.1000/a#b?c'), 'https://doi.org/10.1000/a%23b%3Fc');
eq('doiUrl: vazio', doiUrl(''), '');
eq('doiUrl: não é DOI', doiUrl('https://exemplo.com/artigo'), '');
eq('aspas e editora', [r.entries[1].fields.title, r.entries[1].fields.publisher], ['The TeXbook', 'Addison–Wesley']);
eq('formatação some', r.entries[2].fields.note, 'importante — ver x');
eq('autores', splitAuthors(s.fields.author).map((a) => a.last), ['Silva', 'de Souza', 'Müller']);
eq('partícula sem vírgula', splitAuthors('Ludwig van Beethoven and Maria da Silva').map((a) => a.last), ['van Beethoven', 'da Silva']);
eq('et al.', authorsShort('A, X and B, Y and C, Z and D, W'), 'A et al.');
eq('url com \\u não vira acento', latexToUnicode('\\url{https://u.br}'), 'https://u.br');
eq('\\c c e \\v{s} e \\ss', latexToUnicode('Fran\\c cois {\\v{s}} Stra{\\ss}e'), 'François š Straße');
eq('findDoi em texto', findDoi('Disponível em doi:10.1038/s41586-020-2649-2. Acesso'), '10.1038/s41586-020-2649-2');
// ida e volta
const back = parseBibtex(toBibtex(s)).entries[0];
eq('escrever e ler de novo', back.fields, s.fields);
eq('chave desequilibrada não quebra', parseBibtex(toBibtex({ type: 'misc', citekey: 'x', fields: { title: 'a } b { c' } })).entries.length, 1);
eq('entrada sem campos', parseBibtex('@misc{soachave}').entries[0]?.citekey, 'soachave');
// ---------------------------------------------------------------- autor institucional
const inst = parseBibtex('@book{i, author = {{Instituto Brasileiro de Geografia e Estat{\\\'\\i}stica} and {Minist{\\\'e}rio da Sa{\\\'u}de and Cultura}}, title={X}}').entries[0];
eq('nome entre chaves duplas fica marcado', inst.fields.author, '{Instituto Brasileiro de Geografia e Estatística} and {Ministério da Saúde and Cultura}');
eq('institucional: um nome só, inteiro', splitAuthors(inst.fields.author).map((a) => [a.last, !!a.inst]), [['Instituto Brasileiro de Geografia e Estatística', true], ['Ministério da Saúde and Cultura', true]]);
eq('institucional volta ao BibTeX com chaves', parseBibtex(toBibtex(inst)).entries[0].fields.author, inst.fields.author);

// ---------------------------------------------------------------- ABNT NBR 6023:2025
eq('ABNT: nomes simples', abntNames('Silva, Ana Maria and Souza, Bruno'), 'SILVA, Ana Maria; SOUZA, Bruno');
eq('ABNT: partícula vai para o prenome', abntNames('de Souza, Maria and Ludwig van Beethoven'), 'SOUZA, Maria de; BEETHOVEN, Ludwig van');
eq('ABNT: Neto e Júnior com o sobrenome', abntNames('Mário Assis Neto and Assis, Pedro, Júnior and Castro Filho, José'), 'ASSIS NETO, Mário; ASSIS JÚNIOR, Pedro; CASTRO FILHO, José');
eq('ABNT: 4 ou mais, et al.', abntNames('A, X and B, Y and C, Z and D, W'), 'A, X et al');
eq('ABNT: and others', abntNames('Lima, Rui and others'), 'LIMA, Rui et al');
eq('ABNT: institucional em maiúsculas', abntNames('{Universidade de São Paulo}'), 'UNIVERSIDADE DE SÃO PAULO');
const A = (type: string, fields: Record<string, string>) => toAbnt({ type, fields });
const art = A('article', { author: 'Silva, Ana and Souza, Bruno', title: 'Leitura ativa: um estudo com estudantes', journal: 'Revista Brasileira de Educação', address: 'Rio de Janeiro', volume: '25', number: '3', pages: '10--25', month: '3', year: '2020', doi: '10.1590/s1413-24782020250010', issn: '1413-2478' });
eq('artigo (texto)', art.text, 'SILVA, Ana; SOUZA, Bruno. Leitura ativa: um estudo com estudantes. Revista Brasileira de Educação, Rio de Janeiro, v. 25, n. 3, p. 10-25, mar. 2020. DOI: https://doi.org/10.1590/s1413-24782020250010.');
eq('artigo (HTML: periódico em negrito)', art.html, 'SILVA, Ana; SOUZA, Bruno. Leitura ativa: um estudo com estudantes. <b>Revista Brasileira de Educação</b>, Rio de Janeiro, v. 25, n. 3, p. 10-25, mar. 2020. DOI: https://doi.org/10.1590/s1413-24782020250010.');
eq('artigo completo não falta nada', art.missing, []);
eq('artigo eletrônico: e-localização e acesso', A('article', { author: 'Lima, Rui', title: 'Dados abertos', journal: 'PLOS ONE', volume: '15', number: '4', eid: 'e0231234', year: '2020', url: 'https://journals.plos.org/x', urldate: '2024-03-05' }).text, 'LIMA, Rui. Dados abertos. PLOS ONE, v. 15, n. 4, e0231234, 2020. Disponível em: https://journals.plos.org/x. Acesso em: 5 mar. 2024.');
const url0 = A('misc', { author: 'Lima, Rui', title: 'Página', year: '2023', url: 'https://a.b' });
eq('URL sem data de acesso: avisa', [url0.text, url0.missing], ['LIMA, Rui. Página. 2023. Disponível em: https://a.b.', ['data de acesso']]);
const book = A('book', { author: 'Freire, Paulo', title: 'Pedagogia da autonomia: saberes necessários à prática educativa', edition: '25', address: 'São Paulo', publisher: 'Paz e Terra', year: '1996' });
eq('livro', book.html, 'FREIRE, Paulo. <b>Pedagogia da autonomia</b>: saberes necessários à prática educativa. 25. ed. São Paulo: Paz e Terra, 1996.');
eq('livro: 1. ed. não aparece', A('book', { author: 'Freire, Paulo', title: 'X', edition: '1', address: 'Recife', publisher: 'E', year: '1990' }).text, 'FREIRE, Paulo. X. Recife: E, 1990.');
const bsl = A('book', { author: 'Freire, Paulo', title: 'X', year: '1990' });
eq('livro sem local nem editora: [S. l.: s. n.]', [bsl.text, bsl.missing], ['FREIRE, Paulo. X. [S. l.: s. n.], 1990.', ['editora', 'local']]);
eq('livro só com editora: [S. l.]', A('book', { author: 'Freire, Paulo', title: 'X', publisher: 'E', year: '1990' }).text, 'FREIRE, Paulo. X. [S. l.]: E, 1990.');
eq('livro organizado (só editor)', A('book', { editor: 'Souza, Bruno', title: 'Coletânea', address: 'Curitiba', publisher: 'UFPR', year: '2019' }).text, 'SOUZA, Bruno (org.). Coletânea. Curitiba: UFPR, 2019.');
eq('sem autor: título primeiro, primeira palavra em maiúsculas, sem negrito', A('book', { title: 'Diagnóstico do setor editorial brasileiro', address: 'São Paulo', publisher: 'CBL', year: '1993' }).html, 'DIAGNÓSTICO do setor editorial brasileiro. São Paulo: CBL, 1993.');
eq('capítulo (incollection)', A('incollection', { author: 'Lima, Rui', title: 'Memória e escola', booktitle: 'Ensaios de psicologia', editor: 'Souza, Bruno and Reis, Eva', address: 'Porto Alegre', publisher: 'Artmed', year: '2015', pages: '45--60' }).html, 'LIMA, Rui. Memória e escola. In: SOUZA, Bruno; REIS, Eva (org.). <b>Ensaios de psicologia</b>. Porto Alegre: Artmed, 2015. p. 45-60.');
eq('capítulo numerado (inbook)', A('inbook', { author: 'Lima, Rui', title: 'Psicologia escolar', chapter: '3', address: 'Belo Horizonte', publisher: 'Autêntica', year: '2010', pages: '50--70' }).text, 'LIMA, Rui. Psicologia escolar. Belo Horizonte: Autêntica, 2010. cap. 3, p. 50-70.');
eq('trabalho em evento', A('inproceedings', { author: 'Reis, Eva', title: 'Estudo em pares', booktitle: 'Anais do Congresso Brasileiro de Educação', address: 'Natal', publisher: 'SBE', year: '2018', pages: '120--128' }).html, 'REIS, Eva. Estudo em pares. In: CONGRESSO BRASILEIRO DE EDUCAÇÃO, 2018, Natal. <b>Anais</b> [...]. Natal: SBE, 2018. p. 120-128.');
eq('evento em inglês, sem cidade (2025)', A('inproceedings', { author: 'Reis, Eva', title: 'Peer study', booktitle: 'Proceedings of the International Conference on Learning', publisher: 'ACM', year: '2021' }).text, 'REIS, Eva. Peer study. In: INTERNATIONAL CONFERENCE ON LEARNING, 2021. Proceedings [...]. [S. l.]: ACM, 2021.');
eq('tese', A('phdthesis', { author: 'Costa, Davi', title: 'Repetição espaçada no ensino médio', school: 'Universidade de São Paulo', address: 'São Paulo', year: '2022' }).html, 'COSTA, Davi. <b>Repetição espaçada no ensino médio</b>. 2022. Tese (Doutorado) – Universidade de São Paulo, São Paulo, 2022.');
eq('dissertação', A('mastersthesis', { author: 'Costa, Davi', title: 'Leitura', school: 'UFPR', address: 'Curitiba', year: '2017' }).text, 'COSTA, Davi. Leitura. 2017. Dissertação (Mestrado) – UFPR, Curitiba, 2017.');
eq('TCC pelo campo type', A('mastersthesis', { author: 'Costa, Davi', title: 'Leitura', school: 'UFPR', year: '2017', type: 'Trabalho de Conclusão de Curso (Graduação em Pedagogia)' }).text, 'COSTA, Davi. Leitura. 2017. Trabalho de Conclusão de Curso (Graduação em Pedagogia) – UFPR, 2017.');
eq('relatório técnico', A('techreport', { author: '{Instituto Nacional de Estudos e Pesquisas Educacionais}', title: 'Censo escolar', institution: 'INEP', address: 'Brasília', year: '2023', number: '12' }).text, 'INSTITUTO NACIONAL DE ESTUDOS E PESQUISAS EDUCACIONAIS. Censo escolar. Brasília: INEP, 2023. (Relatório técnico, n. 12).');
const empty = A('article', { title: 'Só título' });
eq('o que falta (artigo sem autor, ano e periódico)', empty.missing, ['autor', 'ano', 'periódico']);
eq('sem ano: marca no texto', empty.text.includes('[sem data]'), true);
const lst = toAbntList([{ type: 'book', fields: { author: 'Zé, A', title: 'Z', publisher: 'E', address: 'L', year: '2000' } }, { type: 'book', fields: { author: 'Álvares, B', title: 'A', year: '2001' } }]);
eq('lista em ordem alfabética (sem acento)', lst.text.split('\n\n').map((x) => x.slice(0, 4)), ['ÁLVA', 'ZÉ, ']);
eq('lista: um parágrafo por referência', (lst.html.match(/<p>/g) ?? []).length, 2);
eq('lista: o que falta, por item', lst.missing.map((m) => m.missing), [['editora', 'local']]);
console.log(ok ? "Todos os testes do BibTeX passaram." : "Há testes do BibTeX falhando.");
process.exit(ok ? 0 : 1);
