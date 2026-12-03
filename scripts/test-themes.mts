// Temas (0.8.0, M4): npm run test:temas
import { AUTO, BUILTIN, contrast, contrastIssues, derive, fontStack, inkOn, isDarkColor, luminance, mix, newThemeId, okFont, resolveTheme, sanitizeTheme, VARS } from '../src/lib/core/themes.ts';

let ok = true;
const eq = (name: string, got: unknown, want: unknown) => {
  const pass = JSON.stringify(got) === JSON.stringify(want);
  console.log((pass ? 'ok    ' : 'FALHA ') + name + (pass ? '' : `\n      obtido:   ${JSON.stringify(got)}\n      esperado: ${JSON.stringify(want)}`));
  if (!pass) ok = false;
};

eq('luminância do branco e do preto', [luminance('#FFF'), luminance('#000000')], [1, 0]);
eq('contraste preto e branco = 21', Math.round(contrast('#000', '#fff')), 21);
eq('mistura no meio', mix('#000000', '#FFFFFF', 0.5), '#808080');
eq('texto sobre destaque azul: branco', inkOn('#2B45C4'), '#FFFFFF');
eq('texto sobre destaque amarelo: escuro', inkOn('#F2C94C'), '#111111');

eq('5 temas prontos', BUILTIN.map((t) => t.name), ['Claro', 'Escuro', 'Sépia', 'Azul noite', 'Alto contraste']);
for (const t of BUILTIN) {
  eq(`${t.name}: todas as cores`, Object.keys(VARS).every((k) => /^#[0-9A-F]{6}$/.test((t.c as any)[k])), true);
  eq(`${t.name}: escuro bate com o painel`, t.dark, isDarkColor(t.c.panel));
  eq(`${t.name}: sem problemas de contraste`, contrastIssues(t), []);
}

eq('automático: claro no sistema claro', resolveTheme(AUTO, [], false).id, 'claro');
eq('automático: escuro no sistema escuro', resolveTheme(undefined, [], true).id, 'escuro');
eq('pronto pelo id', resolveTheme('sepia', [], true).id, 'sepia');
const mine = { ...derive(BUILTIN[0], { accent: '#7A1FA2' }), id: 'tema-abc123', name: 'Meu' };
eq('próprio pelo id', resolveTheme('tema-abc123', [mine], false).name, 'Meu');
eq('tema apagado volta ao automático', resolveTheme('tema-sumiu', [mine], true).id, 'escuro');

const d = derive(BUILTIN[0], { panel: '#202020', ink: '#EEEEEE', paper: '#1A1A1A' });
eq('derivar: painel escuro vira tema escuro', d.dark, true);
eq('derivar: régua e margem do escuro quando o papel escurece', [d.c.rule, d.c.margin], [BUILTIN[1].c.rule, BUILTIN[1].c.margin]);
eq('derivar: texto sobre o destaque recalculado', derive(BUILTIN[0], { accent: '#FFE066' }).c.accentInk, '#111111');
eq('derivar: não é pronto', derive(BUILTIN[0], {}).builtin, false);
eq('contraste ruim é apontado', contrastIssues(derive(BUILTIN[0], { ink: '#C0C0C0' })).length >= 1, true);

eq('fonte aceita', okFont('Noto Serif Display'), true);
eq('fonte com aspas é recusada', okFont('Evil"; } body { x'), false);
eq('fonte vazia é recusada', okFont(''), false);
eq('pilha com reserva', fontStack('hand', 'Comic Neue'), '"Comic Neue","Caveat","Segoe Print","Comic Sans MS",cursive');
eq('pilha sem escolha = padrão', fontStack('ui'), '"IBM Plex Sans","Segoe UI",Roboto,sans-serif');

const s = sanitizeTheme({ id: 'tema-x1', name: '  Noite roxa  ', dark: true, c: { panel: '#221133', ink: '#ffffff', desk: 'nada' }, f: { ui: 'Inter', hand: 'x"y' } });
eq('sanitizar: nome e cores válidas', [s?.name, s?.c.panel, s?.c.ink], ['Noite roxa', '#221133', '#FFFFFF']);
eq('sanitizar: cor inválida fica a do base', s?.c.desk, BUILTIN[1].c.desk);
eq('sanitizar: fonte inválida sai', s?.f, { ui: 'Inter' });
eq('sanitizar: id de tema pronto é recusado', sanitizeTheme({ id: 'claro', c: {} }), null);
eq('sanitizar: id inválido é recusado', sanitizeTheme({ id: 'A B', c: {} }), null);
eq('id novo não repete', newThemeId(['x']).startsWith('tema-'), true);

console.log(ok ? 'Todos os testes dos temas passaram.' : 'Há testes dos temas falhando.');
process.exit(ok ? 0 : 1);
