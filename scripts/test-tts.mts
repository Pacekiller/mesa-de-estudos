// Testes do texto da leitura em voz alta: npm run test:tts
import { guessLang, joinItems, pageSentences, pastUntil, sentenceAt, splitLong, splitSentences } from '../src/lib/tts/text.ts';

let fails = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) {
    fails++;
    console.log(`FALHA ${name}\n  obtido:   ${JSON.stringify(got)}\n  esperado: ${JSON.stringify(want)}`);
  }
};
const parts = (t: string) => splitSentences(t).map(([a, b]) => t.slice(a, b));

// junção dos itens
eq('hifenização de fim de linha', joinItems([{ str: 'A recupe-', hasEOL: true }, { str: 'ração do solo.' }]).text, 'A recuperação do solo.');
eq('hífen legítimo antes de maiúscula fica', joinItems([{ str: 'pós-', hasEOL: true }, { str: 'Guerra' }]).text, 'pós-Guerra');
eq('espaço entre linhas', joinItems([{ str: 'primeira', hasEOL: true }, { str: 'segunda' }]).text, 'primeira segunda');
eq('itens colados ganham espaço', joinItems([{ str: 'texto' }, { str: 'itálico' }]).text, 'texto itálico');
eq('espaço já presente não duplica', joinItems([{ str: 'a ' }, { str: 'b' }]).text, 'a b');
eq('ligaduras viram letras', joinItems([{ str: 'eﬁciência' }]).text, 'eficiência');
eq('número de página sozinho some', joinItems([{ str: 'fim.', hasEOL: true }, { str: '12', hasEOL: true }, { str: 'Início' }]).text, 'fim. Início');
const j = joinItems([{ str: 'ab', hasEOL: true }, { str: 'cd' }]);
eq('mapa caractere → item', [j.owner[0], j.owner[3], j.owner[4]], [0, 1, 1]);

// frases
eq('frases simples', parts('Primeira frase. Segunda frase! Terceira?'), ['Primeira frase.', 'Segunda frase!', 'Terceira?']);
eq('abreviações não cortam', parts('O Dr. Silva e a Profa. Lima, conforme Fig. 2, estudaram. Fim.'), ['O Dr. Silva e a Profa. Lima, conforme Fig. 2, estudaram.', 'Fim.']);
eq('et al. e iniciais', parts('Segundo Souza et al. (2020), J. R. Tolkien escreveu. Depois.'), ['Segundo Souza et al. (2020), J. R. Tolkien escreveu.', 'Depois.']);
eq('e.g. em inglês', parts('Some tools, e.g. Zotero, work. Others do not.'), ['Some tools, e.g. Zotero, work.', 'Others do not.']);
eq('números decimais', parts('O valor foi 3.5 mm. Depois caiu.'), ['O valor foi 3.5 mm.', 'Depois caiu.']);
eq('aspas fecham a frase', parts('Ele disse "basta." Então saiu.'), ['Ele disse "basta."', 'Então saiu.']);

// longas
const long = 'Palavra '.repeat(80).trim() + '.';
const lp = splitLong(long, 0, long.length, 100);
eq('quebra frase longa', lp.every(([a, b]) => b - a <= 100) && lp.length >= 6, true);
const comma = 'a'.repeat(60) + ', ' + 'b'.repeat(60) + '.';
eq('prefere quebrar na vírgula', splitLong(comma, 0, comma.length, 100).map(([a, b]) => comma.slice(a, b)), ['a'.repeat(60) + ',', 'b'.repeat(60) + '.']);

// idioma
eq('português', guessLang('Este estudo mostra que a recuperação do solo não é simples para os produtores.'), 'pt');
eq('inglês', guessLang('This study shows that the recovery of the soil is not simple for the farmers.'), 'en');
eq('sem pista', guessLang('Figura 3'), null);

// página
const items = [
  { str: 'Resumo. Este trabalho avalia a recupe-', hasEOL: true },
  { str: 'ração de áreas degradadas com', hasEOL: true },
  { str: 'espécies nativas. ' },
  { str: 'Abstract. This paper evaluates the recovery of degraded areas with native species.' }
];
const ss = pageSentences(items, 3, 'auto');
eq('frases da página', ss.map((s) => s.text), ['Resumo. Este trabalho avalia a recuperação de áreas degradadas com espécies nativas.', 'Abstract. This paper evaluates the recovery of degraded areas with native species.']);
eq('idioma por frase', ss.map((s) => s.lang), ['pt', 'en']);
eq('intervalo de itens', ss.map((s) => [s.first, s.last]), [[0, 2], [3, 3]]);
eq('página marcada', ss[0].page, 3);
eq('idioma fixo', pageSentences(items, 1, 'en').map((s) => s.lang), ['en', 'en']);
eq('frase no item escolhido', sentenceAt(ss, 3), 1);
eq('número de página no fim da página some', joinItems([{ str: 'última frase.', hasEOL: true }, { str: '1' }]).text.trim(), 'última frase.');
eq('trecho sem letras não é lido', pageSentences([{ str: 'Texto aqui. 12 34 56.' }], 1, 'pt').map((s) => s.text), ['Texto aqui.']);
eq('página vazia', pageSentences([{ str: ' ' }, { str: '7', hasEOL: true }], 1, 'auto'), []);

// ler a seleção (0.7.0): para depois da frase que contém o último item
const U = { page: 2, item: 7 };
eq('sem fim: nunca para', pastUntil({ page: 9, first: 0 }, undefined), false);
eq('frase que começa antes do fim: lê', pastUntil({ page: 2, first: 5 }, U), false);
eq('frase que contém o fim: lê', pastUntil({ page: 2, first: 7 }, U), false);
eq('frase depois do fim: para', pastUntil({ page: 2, first: 8 }, U), true);
eq('página seguinte: para', pastUntil({ page: 3, first: 0 }, U), true);
eq('página anterior: lê', pastUntil({ page: 1, first: 99 }, U), false);

if (fails) {
  console.log(`${fails} teste(s) falharam.`);
  process.exit(1);
}
console.log('Todos os testes da leitura em voz alta passaram.');
