import type { WidgetRec } from './types';
import { getDef } from './registry.svelte';
import { FILLS, uid } from './util';
import { MAIN_DESK } from './types';

/** Widgets de exemplo da primeira abertura. Todos marcados como exemplo no título. */
export function seedWidgets(): WidgetRec[] {
  let z = 0;
  const mk = (type: string, title: string, x: number, y: number, w: number, h: number, data: any): WidgetRec => ({
    id: uid(), type, title, x, y, w, h, z: ++z, closed: false, kept: false, data, updatedAt: Date.now(),
    desk: MAIN_DESK, permanent: false, global: false, hiddenIn: [], places: {}, mentions: [], gone: false, heir: '', toolsHidden: false
  });
  const list = [
    mk('sticky', 'Nota (exemplo)', 24, 24, 216, 204, {
      text: 'Revisar cap. 3 antes de sexta.\n\nEstas notas podem ficar umas sobre as outras.', color: FILLS[0]
    }),
    mk('sticky', 'Nota (exemplo)', 60, 84, 216, 192, {
      text: 'Clique numa nota para trazê-la para a frente.\nAs bolinhas trocam a cor.', color: FILLS[2]
    }),
    mk('cards', 'Cards (exemplo)', 300, 24, 336, 312, {
      idx: 0,
      cards: [
        { id: 'c1', kind: 'conceito', front: 'Recuperação ativa', back: 'Tentar lembrar o conteúdo sem olhar o material. O esforço de buscar a resposta na memória fortalece a retenção mais do que reler.', status: '' },
        { id: 'c2', kind: 'conceito', front: 'Efeito de espaçamento', back: 'Distribuir as revisões ao longo de dias fixa melhor do que concentrar tudo numa sessão só.', status: '' },
        { id: 'c3', kind: 'citacao', front: 'Não é porque as coisas são difíceis que não ousamos; é porque não ousamos que elas são difíceis.', back: 'Sêneca, Cartas a Lucílio (carta 104).', status: '' }
      ]
    }),
    mk('timer', 'Foco', 660, 24, 264, 384, getDef('timer')!.create()),
    mk('tasks', 'Tarefas (exemplo)', 948, 24, 276, 300, {
      items: [
        { id: 'i1', text: 'Ler o capítulo 3', done: true },
        { id: 'i2', text: 'Criar 5 cards do capítulo', done: false },
        { id: 'i3', text: 'Fechar o mapa mental', done: false }
      ]
    }),
    mk('notebook', 'Caderno (exemplo)', 24, 348, 552, 396, {
      v: 2,
      html:
        '<p><span style="font-size: 25px"><strong>Resumo da aula</strong></span></p>' +
        '<p>Selecione um trecho e use a barra acima para <strong>negrito</strong>, <em>itálico</em>, <u>sublinhado</u>, <s>tachado</s> e <mark>marca-texto</mark>.</p>' +
        '<ul><li><p>Digite "- ", "1. ", "a) " ou "[ ] " no início da linha para criar listas</p></li>' +
        '<li><p>Tab desce um nível; Shift+Tab sobe</p></li></ul>' +
        '<p>Cole ou arraste imagens direto na folha.</p>' +
        '<p><span style="font-family: Caveat"><span style="font-size: 21px">Também dá para trocar o tipo e o tamanho da fonte.</span></span></p>'
    }),
    mk('mindmap', 'Mapa mental (exemplo)', 600, 432, 624, 420, {
      pan: { x: 0, y: 0 }, zoom: 1,
      nodes: [
        { id: 'n1', x: 0, y: 0, text: 'Técnicas de estudo', shape: 'round', color: FILLS[0] },
        { id: 'n2', x: -200, y: -96, text: 'Recuperação ativa', shape: 'pill', color: FILLS[2] },
        { id: 'n3', x: 204, y: -96, text: 'Repetição espaçada', shape: 'pill', color: FILLS[3] },
        { id: 'n4', x: -196, y: 104, text: 'Cards', shape: 'hex', color: FILLS[4] },
        { id: 'n5', x: 200, y: 108, text: 'Calendário de revisões', shape: 'rect', color: FILLS[5] },
        { id: 'n6', x: 0, y: 132, text: 'Foco?', shape: 'diamond', color: FILLS[1] }
      ],
      edges: [
        { id: 'e1', a: 'n1', b: 'n2', color: 'ink', style: 'arrow' },
        { id: 'e2', a: 'n1', b: 'n3', color: 'ink', style: 'arrow' },
        { id: 'e3', a: 'n2', b: 'n4', color: '#2B6FD6', style: 'dashed' },
        { id: 'e4', a: 'n3', b: 'n5', color: '#1F9D62', style: 'arrow' },
        { id: 'e5', a: 'n1', b: 'n6', color: '#D64545', style: 'both' }
      ]
    })
  ];
  // Os exemplos já nascem no formato atual de cada tipo (sem cópia de "versão anterior").
  for (const w of list) {
    const next = getDef(w.type)?.migrate?.(w.data);
    if (next) {
      delete next.legacy;
      w.data = next;
    }
  }
  return list;
}
