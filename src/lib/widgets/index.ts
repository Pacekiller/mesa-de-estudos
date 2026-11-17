import { registerWidget } from '../core/registry.svelte';
import { FILLS, okColor } from '../core/util';
import Sticky from './Sticky.svelte';
import Cards from './Cards.svelte';
import MindMap from './MindMap.svelte';
import Notebook from './Notebook.svelte';
import Timer from './Timer.svelte';
import Tasks from './Tasks.svelte';
import Reading from './Reading.svelte';
import Srs from './Srs.svelte';
import Cornell from './Cornell.svelte';
import Calendar from './Calendar.svelte';
import Kanban from './Kanban.svelte';

/**
 * Tipos de widget que vêm com a aplicação.
 * Para criar um tipo novo: um componente Svelte que recebe `data` e uma chamada a registerWidget().
 */
registerWidget({
  type: 'sticky', group: 'escrita', name: 'Nota adesiva', icon: 'sticky',
  size: { w: 216, h: 204 }, min: { w: 144, h: 120 },
  create: () => ({ text: '', color: FILLS[0] }),
  component: Sticky,
  frameStyle: (d) => `--sticky:${okColor(d.color, FILLS[0])}`
});
registerWidget({
  type: 'cards', group: 'memoria', name: 'Cards', icon: 'cards',
  size: { w: 336, h: 312 }, min: { w: 264, h: 240 },
  create: () => ({ cards: [], idx: 0 }),
  component: Cards
});
registerWidget({
  type: 'mindmap', group: 'memoria', name: 'Mapa mental', icon: 'map',
  size: { w: 624, h: 420 }, min: { w: 360, h: 288 },
  create: () => ({
    nodes: [{ id: 'n1', x: 0, y: 0, text: 'Ideia central', shape: 'round', color: FILLS[0] }],
    edges: [], pan: { x: 0, y: 0 }, zoom: 1
  }),
  component: MindMap
});
registerWidget({
  type: 'notebook', group: 'escrita', name: 'Caderno', icon: 'note',
  size: { w: 552, h: 396 }, min: { w: 300, h: 216 },
  create: () => ({ html: '' }),
  component: Notebook
});
registerWidget({
  type: 'timer', group: 'organizacao', name: 'Cronômetro', icon: 'timer',
  size: { w: 264, h: 384 }, min: { w: 228, h: 300 },
  create: () => ({
    mode: 'foco', focusMin: 25, breakMin: 5, phase: 'foco', running: false, endAt: 0, remain: null,
    cycles: 0, day: '', swOn: false, swStart: 0, swAcc: 0, alarmTime: '', alarmOn: false, alarmAt: 0
  }),
  component: Timer,
  volatile: ['day']
});
registerWidget({
  type: 'tasks', group: 'organizacao', name: 'Tarefas', icon: 'check',
  size: { w: 276, h: 300 }, min: { w: 204, h: 180 },
  create: () => ({ items: [] }),
  component: Tasks,
  badge: (d) => d.items.filter((i: { done: boolean }) => !i.done).length,
  badgeLabel: 'tarefas abertas'
});
registerWidget({
  type: 'reading', group: 'organizacao', name: 'Leitura', icon: 'book',
  size: { w: 276, h: 204 }, min: { w: 216, h: 180 },
  create: () => ({ book: '', total: 200, page: 0 }),
  component: Reading
});
registerWidget({
  type: 'srs', group: 'memoria', name: 'Repetição espaçada', icon: 'repeat',
  size: { w: 324, h: 300 }, min: { w: 264, h: 228 },
  create: () => ({ cards: [] }),
  component: Srs,
  badge: (d) => d.cards.filter((c: { due: number }) => c.due <= Date.now()).length,
  badgeLabel: 'cards para revisar agora'
});
registerWidget({
  type: 'cornell', group: 'escrita', name: 'Notas Cornell', icon: 'cornell',
  size: { w: 528, h: 420 }, min: { w: 336, h: 300 },
  create: () => ({ topic: '', cues: '', notes: '', summary: '' }),
  component: Cornell
});
registerWidget({
  type: 'calendar', group: 'organizacao', name: 'Calendário', icon: 'calendar',
  size: { w: 324, h: 468 }, min: { w: 276, h: 396 },
  create: () => ({ events: [] }),
  component: Calendar
});
registerWidget({
  type: 'kanban', group: 'organizacao', name: 'Kanban', icon: 'kanban',
  size: { w: 600, h: 336 }, min: { w: 384, h: 228 },
  create: () => ({
    cols: [
      { id: 'todo', name: 'A fazer', cards: [] },
      { id: 'doing', name: 'Fazendo', cards: [] },
      { id: 'done', name: 'Feito', cards: [] }
    ]
  }),
  component: Kanban
});
