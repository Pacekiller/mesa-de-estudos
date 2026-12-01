/**
 * Calculadora (fora das mesas): avaliador de expressões sem eval.
 *
 * Aceita + − × ÷ (ou + - * /), ^ (potência), parênteses, √ (raiz), % e vírgula ou ponto como
 * separador decimal. Porcentagem como nas calculadoras de mão: 200 + 10% = 220,
 * 200 − 10% = 180, 200 × 10% = 20 e 50% sozinho = 0,5. Multiplicação implícita: 2(3+1) = 8.
 */

type Tok = { t: 'num'; v: number } | { t: 'op'; v: string } | { t: '('; v: '(' } | { t: ')'; v: ')' };

export class CalcError extends Error {}

const OPS: Record<string, string> = { '+': '+', '-': '-', '−': '-', '–': '-', '*': '*', '×': '*', 'x': '*', '·': '*', '/': '/', '÷': '/', '^': '^', '%': '%', '√': '√' };

export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const s = src.replace(/\s+/g, '');
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[0-9.,]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.,]/.test(s[j])) j++;
      const raw = s.slice(i, j);
      // "1.234,5" (milhar com ponto) ou "1,234.5"; com um só separador, ele é o decimal
      let n = raw;
      if (raw.includes(',') && raw.includes('.')) n = raw.lastIndexOf(',') > raw.lastIndexOf('.') ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
      else n = raw.replace(',', '.');
      if (!/^\d*\.?\d+$|^\d+\.$/.test(n)) throw new CalcError(`Número inválido: ${raw}`);
      out.push({ t: 'num', v: parseFloat(n) });
      i = j;
    } else if (c === '(' || c === ')') {
      out.push({ t: c, v: c } as Tok);
      i++;
    } else if (OPS[c] && !(c === 'x' && /[a-z]/i.test(s[i + 1] ?? ''))) {
      out.push({ t: 'op', v: OPS[c] });
      i++;
    } else if (s.slice(i, i + 4).toLowerCase() === 'sqrt') {
      out.push({ t: 'op', v: '√' });
      i += 4;
    } else throw new CalcError(`Símbolo não reconhecido: ${c}`);
  }
  return out;
}

/** Valor e se ele veio escrito como porcentagem (para 200 + 10%). */
type Val = { v: number; pct: boolean };

export function evaluate(src: string): number {
  const toks = tokenize(src);
  if (!toks.length) throw new CalcError('Digite uma conta.');
  let i = 0;
  const peek = () => toks[i];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;

  // soma := produto (("+"|"-") produto)*
  function sum(): Val {
    let a = product();
    while (isOp('+') || isOp('-')) {
      const op = toks[i++].v;
      const b = product();
      const delta = b.pct ? (a.v * b.v) : b.v;
      a = { v: op === '+' ? a.v + delta : a.v - delta, pct: false };
    }
    return a;
  }
  // produto := unário (("*"|"/") unário | unário implícito)*
  function product(): Val {
    let a = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const op = toks[i++].v;
        const b = unary();
        if (op === '/' && b.v === 0) throw new CalcError('Divisão por zero.');
        a = { v: op === '*' ? a.v * b.v : a.v / b.v, pct: false };
      } else if (peek()?.t === '(' || peek()?.t === 'num' || isOp('√')) {
        // 2(3) ou (1+1)(2) ou 2√9
        const b = power();
        a = { v: a.v * b.v, pct: false };
      } else return a;
    }
  }
  // unário := ("-"|"+") unário | potência   (-2^2 = -(2^2) = -4)
  function unary(): Val {
    if (isOp('-')) {
      i++;
      const a = unary();
      return { v: -a.v, pct: a.pct };
    }
    if (isOp('+')) {
      i++;
      return unary();
    }
    return power();
  }
  // potência := raiz ("^" unário)?   (à direita: 2^3^2 = 2^9; 2^-1 = 0,5)
  function power(): Val {
    const a = root();
    if (isOp('^')) {
      i++;
      const b = unary();
      const v = Math.pow(a.v, b.v);
      if (!isFinite(v)) throw new CalcError('Resultado grande demais.');
      return { v, pct: false };
    }
    return a;
  }
  function root(): Val {
    if (isOp('√')) {
      i++;
      const a = isOp('-') || isOp('+') ? unary() : root();
      if (a.v < 0) throw new CalcError('Raiz de número negativo.');
      return { v: Math.sqrt(a.v), pct: false };
    }
    return postfix();
  }
  function postfix(): Val {
    let a = atom();
    while (isOp('%')) {
      i++;
      a = { v: a.v / 100, pct: true };
    }
    return a;
  }
  function atom(): Val {
    const t = toks[i];
    if (!t) throw new CalcError('A conta está incompleta.');
    if (t.t === 'num') {
      i++;
      return { v: t.v, pct: false };
    }
    if (t.t === '(') {
      i++;
      const a = sum();
      if (peek()?.t === ')') i++; // parêntese não fechado no fim: fecha sozinho
      else if (i < toks.length) throw new CalcError('Falta fechar um parêntese.');
      return { v: a.v, pct: false };
    }
    throw new CalcError('A conta está incompleta.');
  }

  const r = sum();
  if (i < toks.length) throw new CalcError(toks[i].t === ')' ? 'Parêntese fechado sem abrir.' : 'A conta está incompleta.');
  if (!isFinite(r.v)) throw new CalcError('Resultado grande demais.');
  // tira o ruído do ponto flutuante (0,1 + 0,2 = 0,3)
  return Number(r.v.toPrecision(12));
}

/** Resultado para mostrar: vírgula decimal e milhar com ponto. */
export const formatResult = (n: number) =>
  Math.abs(n) >= 1e15 || (n !== 0 && Math.abs(n) < 1e-9) ? n.toExponential(6).replace('.', ',') : n.toLocaleString('pt-BR', { maximumFractionDigits: 10 });

/** Resultado para continuar a conta: vírgula decimal, sem milhar. */
export const inputOf = (n: number) => n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }).replace('.', ',');
