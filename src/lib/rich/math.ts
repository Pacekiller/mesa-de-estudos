/**
 * Fórmulas (KaTeX) no texto rico: Caderno, Cards, Repetição espaçada, Nota adesiva, Pilha de
 * notas e caixas de texto da Imagem.
 *
 * No HTML guardado, uma fórmula é só o código LaTeX num atributo:
 *   na linha:  <span data-type="inline-math" data-latex="x^2"></span>
 *   em bloco:  <div data-type="block-math" data-latex="\sum_{i=1}^n i"></div>
 * O editor (extensão oficial do TipTap) e o texto só de leitura (renderMathIn) desenham com
 * o KaTeX. O KaTeX é carregado sob demanda, junto com o editor ou quando há fórmula na tela.
 *
 * Digitação (padrão do LaTeX e do Markdown):
 *   $a^2+b^2=c^2$   fórmula na linha
 *   $$\int_0^1 x\,dx$$   sozinho num parágrafo: fórmula em bloco
 * "R$ 10" e "US$20" não viram fórmula: o $ de abertura não pode vir logo depois de uma letra
 * ou número nem antes de um espaço, e o de fechamento não pode vir depois de um espaço.
 */
import type { KatexOptions } from 'katex';

/** Opções do KaTeX: sem comandos que abrem links ou imagens; erro aparece em vermelho, sem quebrar. */
export const KATEX: KatexOptions = {
  throwOnError: false,
  errorColor: '#D93025',
  output: 'htmlAndMathml',
  trust: false,
  strict: 'ignore',
  maxSize: 50,
  maxExpand: 1000
};

/** Tamanho máximo do código de uma fórmula. */
export const LATEX_MAX = 2000;

/* --------------------------------------------------------------- digitação */

/**
 * Fórmula na linha que acabou de ser fechada com $ no fim do texto (para a regra de digitação).
 * Devolve onde começa, o trecho inteiro e o código.
 */
export function findInlineDollar(text: string): { index: number; text: string; latex: string } | null {
  if (!text.endsWith('$') || text.endsWith('$$')) return null;
  const close = text.length - 1;
  const before = text[close - 1];
  if (!before || /\s/.test(before)) return null;
  // procura o $ de abertura mais próximo
  for (let i = close - 1; i >= 0; i--) {
    if (text[i] !== '$') continue;
    if (text[i - 1] === '\\') continue; // \$ é um cifrão literal dentro da fórmula
    const prev = text[i - 1];
    const next = text[i + 1];
    if (prev === '$' || (prev && /[\p{L}\p{N}]/u.test(prev))) return null;
    if (!next || /\s/.test(next) || i + 1 === close) return null;
    const latex = text.slice(i + 1, close);
    if (latex.length > LATEX_MAX) return null;
    return { index: i, text: text.slice(i), latex };
  }
  return null;
}

/** Parágrafo que é só $$…$$: vira fórmula em bloco. */
export const BLOCK_DOLLAR = /^\$\$([^$]+)\$\$$/;

/* ------------------------------------------------- texto só de leitura */

type Katex = typeof import('katex').default;
let katexP: Promise<Katex> | null = null;

/** Carrega o KaTeX (e o CSS dele) uma vez. */
export function loadKatex(): Promise<Katex> {
  katexP ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([m]) => m.default);
  return katexP;
}

const MATH_SEL = 'span[data-type="inline-math"][data-latex], div[data-type="block-math"][data-latex]';

/** Desenha as fórmulas de um HTML já na tela (verso de card, mesa compartilhada, prévia). */
export function renderMathIn(root: HTMLElement) {
  const els = [...root.querySelectorAll<HTMLElement>(MATH_SEL)].filter((el) => el.dataset.drawn !== el.dataset.latex);
  if (!els.length) return;
  void loadKatex().then((katex) => {
    for (const el of els) {
      const latex = (el.dataset.latex ?? '').slice(0, LATEX_MAX);
      const block = el.dataset.type === 'block-math';
      try {
        katex.render(latex, el, { ...KATEX, displayMode: block });
      } catch {
        el.textContent = latex;
      }
      el.classList.add(block ? 'math-block' : 'math-inline');
      el.dataset.drawn = latex;
    }
  });
}

/* ------------------------------------------------- atalhos do editor de fórmulas */

/** Modelos do editor de fórmulas: o que entra no código e um exemplo para a dica. */
export const SNIPPETS: { label: string; tex: string; group: string }[] = [
  { group: 'Básico', label: 'Fração', tex: '\\frac{a}{b}' },
  { group: 'Básico', label: 'Potência', tex: 'x^{2}' },
  { group: 'Básico', label: 'Índice', tex: 'x_{i}' },
  { group: 'Básico', label: 'Raiz', tex: '\\sqrt{x}' },
  { group: 'Básico', label: 'Raiz n', tex: '\\sqrt[n]{x}' },
  { group: 'Básico', label: 'Parênteses', tex: '\\left( x \\right)' },
  { group: 'Básico', label: 'Texto', tex: '\\text{texto}' },
  { group: 'Cálculo', label: 'Somatório', tex: '\\sum_{i=1}^{n} x_i' },
  { group: 'Cálculo', label: 'Integral', tex: '\\int_{a}^{b} f(x)\\,dx' },
  { group: 'Cálculo', label: 'Limite', tex: '\\lim_{x \\to 0} f(x)' },
  { group: 'Cálculo', label: 'Derivada', tex: '\\frac{d}{dx} f(x)' },
  { group: 'Cálculo', label: 'Parcial', tex: '\\frac{\\partial f}{\\partial x}' },
  { group: 'Cálculo', label: 'Vetor', tex: '\\vec{v}' },
  { group: 'Estruturas', label: 'Casos', tex: 'f(x) = \\begin{cases} a & \\text{se } x \\ge 0 \\\\ b & \\text{se } x < 0 \\end{cases}' },
  { group: 'Estruturas', label: 'Matriz', tex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}' },
  { group: 'Estruturas', label: 'Alinhado', tex: '\\begin{aligned} a &= b \\\\ &= c \\end{aligned}' },
  { group: 'Símbolos', label: '≤', tex: '\\le' },
  { group: 'Símbolos', label: '≥', tex: '\\ge' },
  { group: 'Símbolos', label: '≠', tex: '\\ne' },
  { group: 'Símbolos', label: '≈', tex: '\\approx' },
  { group: 'Símbolos', label: '±', tex: '\\pm' },
  { group: 'Símbolos', label: '×', tex: '\\times' },
  { group: 'Símbolos', label: '·', tex: '\\cdot' },
  { group: 'Símbolos', label: '∞', tex: '\\infty' },
  { group: 'Símbolos', label: '→', tex: '\\to' },
  { group: 'Símbolos', label: '⇒', tex: '\\Rightarrow' },
  { group: 'Símbolos', label: '∈', tex: '\\in' },
  { group: 'Símbolos', label: 'ℝ', tex: '\\mathbb{R}' },
  { group: 'Gregas', label: 'α', tex: '\\alpha' },
  { group: 'Gregas', label: 'β', tex: '\\beta' },
  { group: 'Gregas', label: 'γ', tex: '\\gamma' },
  { group: 'Gregas', label: 'δ', tex: '\\delta' },
  { group: 'Gregas', label: 'θ', tex: '\\theta' },
  { group: 'Gregas', label: 'λ', tex: '\\lambda' },
  { group: 'Gregas', label: 'μ', tex: '\\mu' },
  { group: 'Gregas', label: 'π', tex: '\\pi' },
  { group: 'Gregas', label: 'σ', tex: '\\sigma' },
  { group: 'Gregas', label: 'ω', tex: '\\omega' },
  { group: 'Gregas', label: 'Δ', tex: '\\Delta' },
  { group: 'Gregas', label: 'Ω', tex: '\\Omega' }
];
