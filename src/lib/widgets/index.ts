import { registerWidget } from '../core/registry.svelte';
import { FILLS, okColor } from '../core/util';
import Sticky from './Sticky.svelte';
import Cards from './Cards.svelte';
import MindMap from './MindMap.svelte';
import Notebook from './Notebook.svelte';
import Timer from './Timer.svelte';
import Tasks from './Tasks.svelte';
import Reading from './Reading.svelte';

/**
 * Tipos de widget que vêm com a aplicação.
 * Para criar um tipo novo: um componente Svelte que recebe `data` e uma chamada a registerWidget().
 */
registerWidget({
  type: 'sticky', name: 'Nota adesiva', icon: 'sticky',
  size: { w: 216, h: 204 }, min: { w: 144, h: 120 },
  create: () => ({ text: '', color: FILLS[0] }),
  component: Sticky,
  frameStyle: (d) => `--sticky:${okColor(d.color, FILLS[0])}`
});
registerWidget({
  type: 'cards', name: 'Cards', icon: 'cards',
  size: { w: 336, h: 312 }, min: { w: 264, h: 240 },
  create: () => ({ cards: [], idx: 0 }),
  component: Cards
});
registerWidget({
  type: 'mindmap', name: 'Mapa mental', icon: 'map',
  size: { w: 624, h: 420 }, min: { w: 360, h: 288 },
  create: () => ({
    nodes: [{ id: 'n1', x: 0, y: 0, text: 'Ideia central', shape: 'round', color: FILLS[0] }],
    edges: [], pan: { x: 0, y: 0 }, zoom: 1
  }),
  component: MindMap
});
registerWidget({
  type: 'notebook', name: 'Caderno', icon: 'note',
  size: { w: 552, h: 396 }, min: { w: 300, h: 216 },
  create: () => ({ html: '' }),
  component: Notebook
});
registerWidget({
  type: 'timer', name: 'Cronômetro', icon: 'timer',
  size: { w: 264, h: 384 }, min: { w: 228, h: 300 },
  create: () => ({
    mode: 'foco', focusMin: 25, breakMin: 5, phase: 'foco', running: false, endAt: 0, remain: null,
    cycles: 0, day: '', swOn: false, swStart: 0, swAcc: 0, alarmTime: '', alarmOn: false, alarmAt: 0
  }),
  component: Timer
});
registerWidget({
  type: 'tasks', name: 'Tarefas', icon: 'check',
  size: { w: 276, h: 300 }, min: { w: 204, h: 180 },
  create: () => ({ items: [] }),
  component: Tasks
});
registerWidget({
  type: 'reading', name: 'Leitura', icon: 'book',
  size: { w: 276, h: 204 }, min: { w: 216, h: 180 },
  create: () => ({ book: '', total: 200, page: 0 }),
  component: Reading
});
