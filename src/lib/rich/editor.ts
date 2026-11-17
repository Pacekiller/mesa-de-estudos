/**
 * Editor rico da mesa (TipTap). Este módulo é carregado sob demanda, na primeira vez
 * que um widget com texto rico aparece, para não pesar na abertura do app.
 */
import { Editor, Extension, wrappingInputRule } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { BulletList, OrderedList, TaskItem, TaskList } from '@tiptap/extension-list';
import { Highlight } from '@tiptap/extension-highlight';
import { FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style';
import { Placeholder } from '@tiptap/extensions';
import { actionFor, comboOf, EDITOR_FACTORY } from '../core/shortcuts.svelte';
import { hasMarkup, textToHtml } from './convert';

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
    case 'indent': return tab(editor, 1);
    case 'outdent': return tab(editor, -1);
  }
  return false;
}

export const setFont = (editor: Editor, family: string) =>
  family ? editor.chain().focus().setFontFamily(family).run() : editor.chain().focus().unsetFontFamily().run();
export const setSize = (editor: Editor, px: string) =>
  px ? editor.chain().focus().setFontSize(px).run() : editor.chain().focus().unsetFontSize().run();

/* -------------------------------------------- teclado personalizável e colar */

function keysAndPaste(getEditor: () => Editor) {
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
            handlePaste: (_view, ev) => {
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
}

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
      Indent,
      Placeholder.configure({ placeholder: o.placeholder ?? '' }),
      keysAndPaste(() => editor)
    ],
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        ...(o.label ? { 'aria-label': o.label } : {}),
        spellcheck: 'true'
      }
    },
    onUpdate: ({ editor }) => o.onChange(editor.isEmpty ? '' : editor.getHTML()),
    onTransaction: () => o.onTransaction?.(),
    onBlur: () => o.onBlur?.()
  });
  return editor;
}
