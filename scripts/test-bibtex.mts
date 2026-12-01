// Testes do leitor e da escrita de BibTeX (etapa 5, fase 4). Uso: npm run test:bib (Node 22.6+).
import { parseBibtex, toBibtex, latexToUnicode, splitAuthors, authorsShort, cleanDoi, findDoi } from '../src/lib/bib/bibtex.ts';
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
console.log(ok ? "Todos os testes do BibTeX passaram." : "Há testes do BibTeX falhando.");
process.exit(ok ? 0 : 1);
