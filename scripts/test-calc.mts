// Testes da calculadora: npm run test:calc
import { CalcError, evaluate, formatResult, inputOf } from '../src/lib/calc/calc.ts';

let fails = 0;
const eq = (expr: string, want: number | string) => {
  let got: number | string;
  try {
    got = evaluate(expr);
  } catch (e) {
    got = e instanceof CalcError ? `erro: ${e.message}` : `EXCEÇÃO: ${e}`;
  }
  const ok = typeof want === 'string' ? String(got).startsWith(want) : got === want;
  if (!ok) {
    fails++;
    console.log(`FALHA ${expr}\n  obtido:   ${got}\n  esperado: ${want}`);
  }
};

eq('1+2*3', 7);
eq('(1+2)*3', 9);
eq('10/4', 2.5);
eq('2^3^2', 512);
eq('-2^2', -4);
eq('(-2)^2', 4);
eq('0,1+0,2', 0.3);
eq('0.1+0.2', 0.3);
eq('1.234,5 + 1', 1235.5);
eq('7 × 6 ÷ 3 − 1', 13);
eq('√9 + √(16)', 7);
eq('2√9', 6);
eq('2(3+1)', 8);
eq('(1+1)(2+2)', 8);
eq('200 + 10%', 220);
eq('200 - 10%', 180);
eq('200 × 10%', 20);
eq('50%', 0.5);
eq('(2+3', 5);
eq('1/0', 'erro: Divisão por zero');
eq('√-4', 'erro: Raiz de número negativo');
eq('2+', 'erro: A conta está incompleta');
eq('2)', 'erro: Parêntese fechado sem abrir');
eq('2 & 3', 'erro: Símbolo não reconhecido');
eq('', 'erro: Digite uma conta');
eq('1,2,3', 'erro: Número inválido');
eq('10^400', 'erro: Resultado grande demais');

const fr = [formatResult(1234567.891), formatResult(0.5), inputOf(1234.5), inputOf(1e21), inputOf(-0.25)];
const want = ['1.234.567,891', '0,5', '1234,5', '1000000000000000000000', '-0,25'];
if (JSON.stringify(fr) !== JSON.stringify(want)) {
  fails++;
  console.log(`FALHA formatação\n  obtido:   ${JSON.stringify(fr)}\n  esperado: ${JSON.stringify(want)}`);
}
eq('2^-1', 0.5);
eq('√-4', 'erro: Raiz de número negativo');
eq(inputOf(evaluate('1/4')) + '*4', 1);

if (fails) {
  console.log(`${fails} teste(s) falharam.`);
  process.exit(1);
}
console.log('Todos os testes da calculadora passaram.');
