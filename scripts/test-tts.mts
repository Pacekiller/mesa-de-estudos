// Testes do texto da leitura em voz alta: npm run test:tts
import { guessLang, joinItems, pageSentences, pastUntil, sentenceAt, splitLong, splitSentences } from '../src/lib/tts/text.ts';
import { allowedVoices, isOnlineVoice, pickVoice, voiceOptionLabel } from '../src/lib/tts/vozes.ts';
import { COMMERCIAL_NOTICE, PHONON_ATTRIBUTION, PHONON_NOTICE, effectiveEngine, neuralAllowed } from '../src/lib/tts/licenca.ts';
import { buildModel, samplePages, skipItems, type GeoItem, type PageGeo } from '../src/lib/tts/layout.ts';

let fails = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) {
    fails++;
    console.log(`FALHA ${name}\n  obtido:   ${JSON.stringify(got)}\n  esperado: ${JSON.stringify(want)}`);
  }
};
const parts = (t: string) => splitSentences(t).map(([a, b]) => t.slice(a, b));

// vozes do sistema: só locais por padrão (as online enviam o texto ao fornecedor)
const VZ = [
  { voiceURI: 'g', name: 'Google português do Brasil', localService: false },
  { voiceURI: 'l1', name: 'Luciana', localService: true },
  { voiceURI: 'l2', name: 'Felipe', localService: true }
];
eq('voz online é reconhecida', VZ.map(isOnlineVoice), [true, false, false]);
eq('só locais tira as online da lista', allowedVoices(VZ, true).map((v) => v.voiceURI), ['l1', 'l2']);
eq('com online liberada, todas aparecem', allowedVoices(VZ, false).length, 3);
eq('escolha online é ignorada com só locais', pickVoice(VZ, 'g', true)?.voiceURI, 'l1');
eq('escolha online vale quando liberada', pickVoice(VZ, 'g', false)?.voiceURI, 'g');
eq('padrão prefere voz local mesmo liberada', pickVoice(VZ, '', false)?.voiceURI, 'l1');
eq('sem voz local e só locais: nenhuma voz', pickVoice([VZ[0]], '', true), undefined);
eq('rótulo avisa a voz online', voiceOptionLabel(VZ[0]), 'Google português do Brasil · online (envia o texto)');
eq('rótulo da voz local fica limpo', voiceOptionLabel(VZ[1]), 'Luciana');

// licença da voz neural (P3, item 19): Phonon é CC BY-NC 4.0
eq('servidor comum permite a voz neural', neuralAllowed({ commercial: false }, 'server'), true);
eq('servidor comercial desliga a voz neural', neuralAllowed({ commercial: true }, 'server'), false);
eq('config antiga (sem o campo) permite', neuralAllowed({}, 'server'), true);
eq('modo local ignora o servidor comercial', neuralAllowed({ commercial: true }, 'local'), true);
eq('sem config permite', neuralAllowed(null, 'server'), true);
eq('motor neural vale quando permitido', effectiveEngine('neural', true), 'neural');
eq('servidor comercial força a voz do sistema', effectiveEngine('neural', false), 'system');
eq('voz do sistema continua', effectiveEngine('system', false), 'system');
eq('atribuição cita a licença', PHONON_ATTRIBUTION.license, 'CC BY-NC 4.0');
eq('aviso cita modelo, autor e licença', ['Phonon 40M', 'Gradium', 'CC BY-NC 4.0', 'não comercial'].every((t) => PHONON_NOTICE.includes(t)), true);
eq('aviso comercial explica o desligamento', /comercial/.test(COMMERCIAL_NOTICE) && /vozes locais/.test(COMMERCIAL_NOTICE), true);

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

// ------------------------------------------------ voz só do corpo (0.7.0, M4)
type L = [y: number, size: number, text: string] | GeoItem[];
const pg = (page: number, lines: L[]): PageGeo => ({
  page,
  items: lines.flatMap((l) => (Array.isArray(l) && typeof l[0] === 'number' ? [{ str: l[2] as string, y: l[0] as number, size: l[1] as number, hasEOL: true }] : (l as GeoItem[])))
});
const WORDS = ['alfa', 'beta', 'gama', 'delta', 'épsilon', 'zeta', 'eta', 'teta', 'iota'];
const bodyLines = (from = 0.12, n = 30, page = 1): L[] => Array.from({ length: n }, (_, i) => [from + i * 0.025, 10, `Linha ${WORDS[(page + i) % 9]} do corpo, texto comum de leitura.`] as L);
const book = (n: number): PageGeo => pg(n, [
  [0.05, 8, n % 2 ? 'Revista de Educação, v. 3, n. 2, 2021' : 'SILVA, A. — Leitura ativa'],
  ...bodyLines(0.12, 30, n),
  [0.95, 9, `Página ${n}`]
]);
const pagesB = [1, 2, 3, 4, 5, 6, 7, 8].map(book);
const mB = buildModel(pagesB, 8);
eq('corpo de 10 pt', mB.body, 10);
eq('cabeçalho (par e ímpar na mesma altura) e rodapé repetidos', mB.heads.all.map((y) => +y.toFixed(2)), [0.05, 0.95]);
const all = { head: true, notes: true };
const whys = (p: PageGeo, o = all) => [...skipItems(p, mB, o).entries()].sort((a, b) => a[0] - b[0]).map(([i, w]) => `${p.items[i].str!.slice(0, 12)}:${w}`);
eq('página 3: cabeçalho e "Página 3" saem', whys(pagesB[2]), ['Revista de E:head', 'Página 3:pageno']);
eq('página 4: cabeçalho da página par sai', whys(pagesB[3]), ['SILVA, A. — :head', 'Página 4:pageno']);
eq('primeira página: só o número sai', whys(pagesB[0]), ['Página 1:pageno']);
eq('opção desligada: nada sai', whys(pagesB[2], { head: false, notes: false }), []);
eq('primeira linha do corpo, sempre na mesma altura, fica', whys(pagesB[2]).some((w) => w.startsWith('Linha 0')), false);

const noteP = pg(5, [
  ...bodyLines(0.12, 26),
  [{ str: 'Segundo o autor', y: 0.8, size: 10 }, { str: '1', y: 0.796, size: 6 }, { str: ', a prática conta.', y: 0.8, size: 10, hasEOL: true }],
  [{ str: 'x', y: 0.825, size: 10 }, { str: '2', y: 0.827, size: 6 }, { str: ' é índice de fórmula.', y: 0.825, size: 10, hasEOL: true }],
  [0.88, 8, '¹ Nota de rodapé com a fonte.'],
  [0.895, 8, 'continuação da nota.'],
  [0.91, 8, '† Outra nota marcada.']
]);
eq('nota de rodapé e chamada elevada saem; índice de fórmula fica', whys(noteP), ['1:callout', '¹ Nota de ro:note', 'continuação :note', '† Outra nota:note']);
const caption = pg(5, [...bodyLines(0.12, 28), [0.86, 8, 'Figura 2 – Legenda em fonte menor.']]);
eq('texto pequeno no pé sem número nem símbolo fica (legenda)', whys(caption), []);

const two = [1, 2].map(book);
const m2 = buildModel(two, 2);
eq('PDF de 2 páginas: só números e notas', [m2.heads.all.length, [...skipItems(two[1], m2, all).values()]], [0, ['pageno']]);
eq('amostra espalhada, com a primeira', samplePages(40).length <= 17 && samplePages(40)[0] === 1 && samplePages(40).at(-1) === 40, true);
eq('documento curto: todas as páginas', samplePages(9), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
const art = pg(3, [{ str: 'Cabeçalho marcado', y: 0.04, size: 8, artifact: true, hasEOL: true }, ...bodyLines()]);
eq('PDF marcado: Artifact sai', whys(art).slice(0, 1), ['Cabeçalho ma:artifact']);

if (fails) {
  console.log(`${fails} teste(s) falharam.`);
  process.exit(1);
}
console.log('Todos os testes da leitura em voz alta passaram.');
