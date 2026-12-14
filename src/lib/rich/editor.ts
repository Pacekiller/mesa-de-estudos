/**
 * Editor rico da mesa (TipTap). Este módulo é carregado sob demanda, na primeira vez
 * que um widget com texto rico aparece, para não pesar na abertura do app.
 */
import { Editor, Extension, InputRule, Node, mergeAttributes, wrappingInputRule } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { BulletList, OrderedList, TaskItem, TaskList } from '@tiptap/extension-list';
import { Highlight } from '@tiptap/extension-highlight';
import { Color, FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style';
import { Placeholder } from '@tiptap/extensions';
import { actionFor, comboOf, EDITOR_FACTORY } from '../core/shortcuts.svelte';
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics';
import 'katex/dist/katex.min.css';
import { hasMarkup, textToHtml } from './convert';
import { BLOCK_DOLLAR, KATEX, LATEX_MAX, findInlineDollar } from './math';

export type { Editor };

/* ------------------------------------------------------------------ listas */

/** Marcadores: "•" (padrão) ou "-" (travessão). Digitar "- " cria a de travessão. */
const Bullets = BulletList.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      marker: {
        default: 'disc',
        parseHTML: (el: HTMLElement) => (el.getAttribute('data-marker') === 'dash' ? 'dash' : 'disc'),
        renderHTML: (a: { marker?: string }) => (a.marker === 'dash' ? { 'data-marker': 'dash' } : {})
      }
    };
  },
  addKeyboardShortcuts: () => ({}),
  addInputRules() {
    const rule = (find: RegExp, marker: string) =>
      wrappingInputRule({ find, type: this.type, getAttributes: () => ({ marker }), joinPredicate: (_m, n: PMNode) => n.attrs.marker === marker });
    return [rule(/^\s*(-)\s$/, 'dash'), rule(/^\s*([+*•])\s$/, 'disc')];
  }
});

/** Numerada "1." ou "1)", e com letras "a)". */
const Numbers = OrderedList.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      delim: {
        default: '.',
        parseHTML: (el: HTMLElement) => (el.getAttribute('data-delim') === ')' ? ')' : '.'),
        renderHTML: (a: { delim?: string }) => (a.delim === ')' ? { 'data-delim': ')' } : {})
      }
    };
  },
  addKeyboardShortcuts: () => ({}),
  addInputRules() {
    const same = (type: string, delim: string) => (m: RegExpMatchArray, n: PMNode) =>
      (n.attrs.type || '1') === type && n.attrs.delim === delim;
    return [
      wrappingInputRule({ find: /^(\d+)\.\s$/, type: this.type, getAttributes: (m) => ({ start: +m[1], type: '1', delim: '.' }), joinPredicate: same('1', '.') }),
      wrappingInputRule({ find: /^(\d+)\)\s$/, type: this.type, getAttributes: (m) => ({ start: +m[1], type: '1', delim: ')' }), joinPredicate: same('1', ')') }),
      wrappingInputRule({ find: /^([a-z])\)\s$/, type: this.type, getAttributes: (m) => ({ start: m[1].charCodeAt(0) - 96, type: 'a', delim: ')' }), joinPredicate: same('a', ')') })
    ];
  },
  // O colar de listas numeradas fica com o conversor geral (Paste, abaixo).
  addProseMirrorPlugins: () => []
});

const Checks = TaskList.extend({ addKeyboardShortcuts: () => ({}) });

/* ------------------------------------------------------------- recuo de texto */

const Indent = Extension.create({
  name: 'indent',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (el: HTMLElement) => Math.max(0, Math.min(8, parseInt(el.getAttribute('data-indent') || '0') || 0)),
            renderHTML: (a: { indent?: number }) => (a.indent ? { 'data-indent': String(a.indent) } : {})
          }
        }
      }
    ];
  }
});

/** Tab e Shift+Tab: nível da lista ou recuo do parágrafo. */
function tab(editor: Editor, dir: 1 | -1): boolean {
  for (const t of ['taskItem', 'listItem']) {
    if (editor.isActive(t)) {
      if (dir > 0) editor.commands.sinkListItem(t);
      else editor.commands.liftListItem(t);
      return true; // dentro da lista, Tab nunca tira o foco do editor
    }
  }
  const { state, view } = editor;
  const { from, to } = state.selection;
  const tr = state.tr;
  let changed = false;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return;
    const v = Math.max(0, Math.min(8, (node.attrs.indent || 0) + dir));
    if (v !== node.attrs.indent) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: v });
      changed = true;
    }
  });
  if (changed) view.dispatch(tr);
  // Tab e Shift+Tab nunca tiram o foco do editor no meio da escrita; para sair, Esc.
  return true;
}

/* ------------------------------------------------------------------ imagens */

/** O que o editor precisa para lidar com imagens (fornecido pela mesa). */
export interface ImageHost {
  add(file: Blob, name?: string): Promise<{ key: string; w: number; h: number }>;
  url(key: string): Promise<string | null>;
  error(msg: string): void;
}

/**
 * Imagem em bloco. O HTML guarda só a chave (data-file) e a largura; o endereço real
 * (blob:) é posto pela vista do nó, a partir do armazenamento de imagens.
 */
function imageNode(host: ImageHost) {
  return Node.create({
    name: 'mesaImage',
    group: 'block',
    atom: true,
    draggable: true,
    selectable: true,
    addAttributes() {
      return {
        file: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('data-file'), renderHTML: (a: { file: string }) => ({ 'data-file': a.file }) },
        width: {
          default: null,
          parseHTML: (el: HTMLElement) => parseInt(el.getAttribute('width') || '') || null,
          renderHTML: (a: { width: number | null }) => (a.width ? { width: String(a.width) } : {})
        },
        alt: { default: '', parseHTML: (el: HTMLElement) => el.getAttribute('alt') || '', renderHTML: (a: { alt: string }) => (a.alt ? { alt: a.alt } : {}) }
      };
    },
    parseHTML: () => [{ tag: 'img[data-file]' }],
    renderHTML: ({ HTMLAttributes }) => ['img', mergeAttributes({ class: 'mesa-img' }, HTMLAttributes)],
    addNodeView() {
      return ({ node, getPos, editor }) => {
        let cur = node;
        const dom = document.createElement('div');
        dom.className = 'mesa-img-wrap';
        dom.contentEditable = 'false';
        const img = document.createElement('img');
        img.alt = cur.attrs.alt || 'Imagem';
        img.draggable = false;
        const handle = document.createElement('span');
        handle.className = 'mesa-img-size';
        handle.title = 'Arraste para mudar o tamanho';
        dom.append(img, handle);
        let retry: ReturnType<typeof setTimeout> | undefined;
        const show = (wait = 10_000) => {
          clearTimeout(retry);
          img.style.width = cur.attrs.width ? `${cur.attrs.width}px` : '';
          dom.classList.add('loading');
          const file = cur.attrs.file;
          void host.url(file).then((u) => {
            if (file !== cur.attrs.file) return;
            dom.classList.remove('loading');
            if (u) {
              img.src = u;
              dom.classList.remove('missing');
              dom.title = '';
            } else {
              dom.classList.add('missing');
              dom.title = 'Imagem ainda não disponível: pode estar esperando subir de outro dispositivo.';
              // Tenta de novo de tempos em tempos, enquanto a imagem estiver na folha.
              retry = setTimeout(() => dom.isConnected && show(Math.min(wait * 2, 120_000)), wait);
            }
          });
        };
        show();
        // O puxador não inicia o arrastar da imagem (que move o bloco no texto).
        handle.addEventListener('mousedown', (ev) => ev.preventDefault());
        handle.addEventListener('dragstart', (ev) => ev.preventDefault());
        handle.addEventListener('pointerdown', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const sx = ev.clientX;
          const sw = img.getBoundingClientRect().width;
          const max = (editor.view.dom as HTMLElement).clientWidth - 40;
          handle.setPointerCapture(ev.pointerId);
          let w = sw;
          const mv = (e: PointerEvent) => {
            w = Math.round(Math.max(48, Math.min(max, sw + e.clientX - sx)));
            img.style.width = `${w}px`;
          };
          const up = () => {
            handle.removeEventListener('pointermove', mv);
            handle.removeEventListener('pointerup', up);
            const pos = typeof getPos === 'function' ? getPos() : null;
            if (pos != null) editor.view.dispatch(editor.view.state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, width: w }));
          };
          handle.addEventListener('pointermove', mv);
          handle.addEventListener('pointerup', up);
        });
        return {
          dom,
          update(n) {
            if (n.type !== cur.type) return false;
            const changed = n.attrs.file !== cur.attrs.file;
            cur = n;
            if (changed) show();
            else img.style.width = cur.attrs.width ? `${cur.attrs.width}px` : '';
            return true;
          },
          stopEvent: (ev: Event) => ev.target === handle,
          destroy: () => clearTimeout(retry),
          selectNode: () => dom.classList.add('sel'),
          deselectNode: () => dom.classList.remove('sel'),
          ignoreMutation: () => true
        };
      };
    }
  });
}

/** Guarda as imagens recebidas e as insere onde está o cursor (ou onde foram soltas). */
export async function insertImages(editor: Editor, host: ImageHost, list: File[], at?: number) {
  for (const f of list) {
    try {
      const { key, w } = await host.add(f, f.name);
      const max = Math.max(120, (editor.view.dom as HTMLElement).clientWidth - 90);
      const node = { type: 'mesaImage', attrs: { file: key, width: Math.min(w, max, 480) } };
      if (at != null) {
        editor.chain().focus().insertContentAt(at, node).run();
        at = undefined;
      } else editor.chain().focus().insertContent(node).run();
    } catch (e) {
      host.error(e instanceof Error ? e.message : 'Não foi possível guardar a imagem.');
    }
  }
}

const imagesOf = (dt: DataTransfer | null) => [...(dt?.files ?? [])].filter((f) => f.type.startsWith('image/'));

/* ------------------------------------------------------------------ menções */

/** O que o editor precisa para as menções (fornecido pela mesa, em mentions.svelte.ts). */
export interface MentionApi {
  label(id: string, line: number | null): string;
  watch(id: string, line: number | null, cb: (label: string, alive: boolean) => void): () => void;
  go(id: string, line?: number): void;
  open(owner: unknown, at: { x: number; y: number }, query: string, from: Element | null, choose: (id: string, line: number) => void, mode?: 'w' | 'r'): void;
  close(owner: unknown): void;
  key(ev: KeyboardEvent, owner: unknown): boolean;
}

/**
 * Menção a outro widget. O HTML guarda a chave (data-mention) e a linha (data-line); o texto
 * mostrado é sempre o nome atual, posto pela vista do nó. Menção a uma referência (ref@):
 * o HTML guarda data-ref="<chave>" e o nó leva id "r:<chave>".
 */
function mentionNode(api: MentionApi) {
  return Node.create({
    name: 'mention',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes() {
      return {
        id: {
          default: null,
          parseHTML: (el: HTMLElement) => (el.hasAttribute('data-ref') ? `r:${el.getAttribute('data-ref')}` : el.getAttribute('data-mention')),
          renderHTML: (a: { id: string }) => (a.id?.startsWith('r:') ? { 'data-ref': a.id.slice(2) } : { 'data-mention': a.id })
        },
        line: {
          default: null,
          parseHTML: (el: HTMLElement) => parseInt(el.getAttribute('data-line') || '') || null,
          renderHTML: (a: { line: number | null }) => (a.line ? { 'data-line': String(a.line) } : {})
        }
      };
    },
    parseHTML: () => [{ tag: 'span[data-mention]' }, { tag: 'span[data-ref]' }],
    renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes({ class: 'mention' }, HTMLAttributes), api.label(node.attrs.id, node.attrs.line)],
    renderText: ({ node }) => api.label(node.attrs.id, node.attrs.line),
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('span');
        const isRef = String(node.attrs.id).startsWith('r:');
        dom.className = isRef ? 'mention ref' : 'mention';
        dom.contentEditable = 'false';
        dom.title = isRef ? 'Ctrl+clique para abrir a referência na Bibliografia' : 'Ctrl+clique para abrir o widget citado';
        const stop = api.watch(node.attrs.id, node.attrs.line, (label, alive) => {
          dom.textContent = label;
          dom.classList.toggle('gone', !alive);
        });
        // O texto está sempre editável: o clique simples só posiciona o cursor; Ctrl+clique abre.
        dom.addEventListener('click', (ev) => {
          if (!(ev.ctrlKey || ev.metaKey)) return;
          ev.preventDefault();
          api.go(node.attrs.id, node.attrs.line ?? undefined);
        });
        return {
          dom,
          update: (n) => n.type.name === 'mention' && n.attrs.id === node.attrs.id && n.attrs.line === node.attrs.line,
          destroy: stop,
          ignoreMutation: () => true
        };
      };
    }
  });
}

/** Abre a lista do @ quando o cursor está logo depois de "@busca". */
function checkMention(editor: Editor, api: MentionApi, el: HTMLElement) {
  const { state, view } = editor;
  const sel = state.selection;
  if (!sel.empty || !editor.isFocused || !editor.isEditable) return api.close(editor);
  const $f = sel.$from;
  const before = $f.parent.textBetween(Math.max(0, $f.parentOffset - 41), $f.parentOffset, undefined, '￼');
  // ref@busca cita uma referência da Bibliografia; @busca, um widget.
  const m = /(?:^|[\s(])(ref@|@)([^\s@￼]{0,40})$/i.exec(before);
  if (!m) return api.close(editor);
  const c = view.coordsAtPos(sel.from);
  const from = sel.from - m[2].length - m[1].length;
  const to = sel.from;
  const mode = m[1].length > 1 ? 'r' : 'w';
  api.open(editor, { x: c.left, y: c.bottom + 4 }, m[2], el, (id, line) => {
    editor
      .chain()
      .focus()
      .insertContentAt({ from, to }, [{ type: 'mention', attrs: { id, line: line || null } }, { type: 'text', text: ' ' }])
      .run();
  }, mode);
}

/* ------------------------------------------------------------------ comandos */

export type ListKind = 'bullet' | 'dash' | 'ordered' | 'alpha' | 'task';

export function listStyle(editor: Editor, kind: ListKind) {
  const c = () => editor.chain().focus();
  if (kind === 'task') return c().toggleTaskList().run();
  if (kind === 'bullet' || kind === 'dash') {
    const marker = kind === 'dash' ? 'dash' : 'disc';
    if (editor.isActive('bulletList')) {
      if ((editor.getAttributes('bulletList').marker || 'disc') === marker) return c().toggleBulletList().run();
      return c().updateAttributes('bulletList', { marker }).run();
    }
    return c().toggleBulletList().updateAttributes('bulletList', { marker }).run();
  }
  const type = kind === 'alpha' ? 'a' : '1';
  const delim = kind === 'alpha' ? ')' : '.';
  if (editor.isActive('orderedList')) {
    if ((editor.getAttributes('orderedList').type || '1') === type) return c().toggleOrderedList().run();
    return c().updateAttributes('orderedList', { type, delim }).run();
  }
  return c().toggleOrderedList().updateAttributes('orderedList', { type, delim }).run();
}

/** Qual lista está ativa onde está o cursor. */
export function activeList(editor: Editor): ListKind | null {
  if (editor.isActive('taskList')) return 'task';
  if (editor.isActive('orderedList')) return (editor.getAttributes('orderedList').type || '1') === 'a' ? 'alpha' : 'ordered';
  if (editor.isActive('bulletList')) return editor.getAttributes('bulletList').marker === 'dash' ? 'dash' : 'bullet';
  return null;
}

export function run(editor: Editor, id: string): boolean {
  const c = () => editor.chain().focus();
  switch (id) {
    case 'ed.bold': return c().toggleBold().run();
    case 'ed.italic': return c().toggleItalic().run();
    case 'ed.underline': return c().toggleUnderline().run();
    case 'ed.strike': return c().toggleStrike().run();
    case 'ed.highlight': return c().toggleHighlight().run();
    case 'ed.ordered': return listStyle(editor, 'ordered');
    case 'ed.bullet': return listStyle(editor, 'bullet');
    case 'ed.task': return listStyle(editor, 'task');
    case 'ed.dash': return listStyle(editor, 'dash');
    case 'ed.alpha': return listStyle(editor, 'alpha');
    case 'ed.clear': return c().unsetAllMarks().clearNodes().run();
    case 'ed.math': {
      // Abre o editor de fórmulas: na fórmula selecionada, ou com o texto selecionado como código.
      const open = mathOpeners.get(editor);
      if (!open) return false;
      const sel = editor.state.selection as unknown as { node?: PMNode; from: number };
      if (sel.node && /^(inline|block)Math$/.test(sel.node.type.name)) open({ latex: sel.node.attrs.latex, block: sel.node.type.name === 'blockMath', pos: sel.from });
      else open({ latex: selectedText(editor), block: false, pos: -1 });
      return true;
    }
    case 'indent': return tab(editor, 1);
    case 'outdent': return tab(editor, -1);
  }
  return false;
}

export const setFont = (editor: Editor, family: string) =>
  family ? editor.chain().focus().setFontFamily(family).run() : editor.chain().focus().unsetFontFamily().run();
export const setSize = (editor: Editor, px: string) =>
  px ? editor.chain().focus().setFontSize(px).run() : editor.chain().focus().unsetFontSize().run();
export const setColor = (editor: Editor, color: string) =>
  color ? editor.chain().focus().setColor(color).run() : editor.chain().focus().unsetColor().run();

/* -------------------------------------------- teclado personalizável e colar */

function keysAndPaste(getEditor: () => Editor, images?: ImageHost, mentions?: MentionApi) {
  let plainNext = false;
  return Extension.create({
    name: 'mesaKeys',
    priority: 1000,
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey('mesaKeys'),
          props: {
            handleKeyDown: (_view, ev) => {
              const editor = getEditor();
              if (mentions?.key(ev, editor)) {
                ev.preventDefault();
                return true;
              }
              if (ev.key === 'Tab' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
                const done = tab(editor, ev.shiftKey ? -1 : 1);
                if (done) ev.preventDefault();
                return done;
              }
              if (ev.key === 'Escape') {
                editor.commands.blur();
                return true;
              }
              const combo = comboOf(ev);
              if (!combo) return false;
              if (combo === 'Ctrl+Shift+V') {
                plainNext = true;
                return false;
              }
              const id = actionFor(ev, 'editor');
              if (id) {
                ev.preventDefault();
                run(editor, id);
                return true;
              }
              // Atalho de fábrica do editor que o usuário tirou da ação: fica inerte.
              if (EDITOR_FACTORY.includes(combo)) {
                ev.preventDefault();
                return true;
              }
              return false;
            },
            handleDrop: (view, ev) => {
              const imgs = images ? imagesOf((ev as DragEvent).dataTransfer) : [];
              if (!imgs.length) return false;
              ev.preventDefault();
              const at = view.posAtCoords({ left: (ev as DragEvent).clientX, top: (ev as DragEvent).clientY })?.pos;
              void insertImages(getEditor(), images!, imgs, at);
              return true;
            },
            handlePaste: (_view, ev) => {
              const imgs = images ? imagesOf(ev.clipboardData) : [];
              if (imgs.length) {
                ev.preventDefault();
                void insertImages(getEditor(), images!, imgs);
                return true;
              }
              const plain = plainNext;
              plainNext = false;
              if (plain) return false;
              const dt = ev.clipboardData;
              if (!dt || dt.getData('text/html').trim()) return false;
              const text = dt.getData('text/plain');
              if (!text || !hasMarkup(text)) return false;
              getEditor().commands.insertContent(textToHtml(text));
              return true;
            }
          }
        })
      ];
    }
  });
}

/* ---------------------------------------------------------------- fórmulas */

/** Fórmula clicada no editor (para abrir o editor de fórmulas). */
export interface MathHit {
  latex: string;
  block: boolean;
  pos: number;
}

/**
 * Fórmulas (KaTeX). A extensão oficial digita com $$ (linha) e $$$ (bloco); aqui a digitação
 * segue o LaTeX e o Markdown: $…$ na linha e $$…$$ sozinho num parágrafo para bloco.
 */
function mathNodes(onMath?: (hit: MathHit) => void) {
  const inline = InlineMath.extend({
    addInputRules() {
      return [
        new InputRule({
          find: (text) => {
            const m = findInlineDollar(text);
            return m ? { index: m.index, text: m.text, data: { latex: m.latex } } : null;
          },
          handler: ({ state, range, match }) => {
            const latex = (match as unknown as { data?: { latex?: string } }).data?.latex;
            if (typeof latex !== 'string') return null;
            state.tr.replaceWith(range.from, range.to, this.type.create({ latex }));
          }
        })
      ];
    }
  }).configure({
    katexOptions: { ...KATEX, displayMode: false },
    onClick: onMath ? (node, pos) => onMath({ latex: node.attrs.latex, block: false, pos }) : undefined
  });
  const block = BlockMath.extend({
    addInputRules() {
      return [
        new InputRule({
          find: BLOCK_DOLLAR,
          handler: ({ state, range, match }) => {
            const latex = match[1].trim();
            if (!latex || latex.length > LATEX_MAX) return null;
            const $from = state.doc.resolve(range.from);
            const whole = $from.parent.isTextblock && range.from === $from.start() && range.to === $from.end();
            const at = whole && $from.depth > 0 ? { from: $from.before(), to: $from.after() } : range;
            state.tr.replaceWith(at.from, at.to, this.type.create({ latex }));
          }
        })
      ];
    }
  }).configure({
    katexOptions: { ...KATEX, displayMode: true },
    onClick: onMath ? (node, pos) => onMath({ latex: node.attrs.latex, block: true, pos }) : undefined
  });
  return [inline, block];
}

/**
 * Insere uma fórmula na seleção, ou troca a que está em `pos` (pode passar de linha para
 * bloco e vice-versa). Código vazio apaga a fórmula.
 */
export function putMath(editor: Editor, latex: string, block: boolean, pos?: number): boolean {
  const code = latex.trim().slice(0, LATEX_MAX);
  const type = editor.schema.nodes[block ? 'blockMath' : 'inlineMath'];
  if (!type) return false;
  return editor
    .chain()
    .focus()
    .command(({ tr, state }) => {
      if (pos != null) {
        const old = state.doc.nodeAt(pos);
        if (!old || !/^(inline|block)Math$/.test(old.type.name)) return false;
        if (!code) {
          tr.delete(pos, pos + old.nodeSize);
          return true;
        }
        if (old.type === type) tr.setNodeMarkup(pos, undefined, { latex: code });
        else tr.replaceWith(pos, pos + old.nodeSize, type.create({ latex: code }));
        return true;
      }
      if (!code) return false;
      tr.replaceSelectionWith(type.create({ latex: code }));
      return true;
    })
    .run();
}

/** Texto selecionado (vira o código inicial ao abrir o editor de fórmulas com uma seleção). */
export const selectedText = (editor: Editor) => {
  const { from, to } = editor.state.selection;
  return editor.state.doc.textBetween(from, to, ' ').slice(0, LATEX_MAX);
};

/* ------------------------------------------------------------------ criação */

export interface RichOptions {
  el: HTMLElement;
  html: string;
  placeholder?: string;
  label?: string;
  editable?: boolean;
  onChange(html: string): void;
  onTransaction?(): void;
  onBlur?(): void;
  /** Aceita imagens (colar, soltar, botão). */
  images?: ImageHost;
  /** Menções a outros widgets (o @ abre a lista). */
  mentions?: MentionApi;
  /** Clique numa fórmula: abre o editor de fórmulas. */
  onMath?: (hit: MathHit) => void;
}

/** Quem abre o editor de fórmulas de cada editor (para o atalho). */
const mathOpeners = new WeakMap<Editor, (hit: MathHit) => void>();

export function createRich(o: RichOptions): Editor {
  let editor: Editor;
  editor = new Editor({
    element: o.el,
    content: o.html || '',
    editable: o.editable !== false,
    extensions: [
      StarterKit.configure({
        bulletList: false,
        orderedList: false,
        link: false,
        heading: { levels: [1, 2, 3] },
        trailingNode: false
      }),
      Bullets,
      Numbers,
      Checks,
      TaskItem.configure({
        nested: true,
        a11y: { checkboxLabel: (n, checked) => `${checked ? 'Concluída' : 'Pendente'}: ${n.textContent || 'item vazio'}` }
      }),
      Highlight,
      TextStyle,
      FontFamily,
      FontSize,
      Color,
      Indent,
      Placeholder.configure({ placeholder: o.placeholder ?? '' }),
      keysAndPaste(() => editor, o.images, o.mentions),
      ...(o.images ? [imageNode(o.images)] : []),
      ...(o.mentions ? [mentionNode(o.mentions)] : []),
      ...mathNodes(o.onMath)
    ],
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        ...(o.label ? { 'aria-label': o.label } : {}),
        spellcheck: 'true'
      }
    },
    onUpdate: ({ editor }) => {
      o.onChange(editor.isEmpty ? '' : editor.getHTML());
      if (o.mentions) checkMention(editor, o.mentions, o.el);
    },
    onSelectionUpdate: ({ editor }) => {
      if (o.mentions) checkMention(editor, o.mentions, o.el);
    },
    onTransaction: () => o.onTransaction?.(),
    onBlur: () => {
      queueMicrotask(() => o.mentions?.close(editor));
      o.onBlur?.();
    }
  });
  if (o.onMath) mathOpeners.set(editor, o.onMath);
  return editor;
}
