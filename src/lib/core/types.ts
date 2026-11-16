import type { Component } from 'svelte';

/** Um widget na mesa. `data` é JSON puro e pertence ao tipo do widget. */
export interface WidgetRec<T = any> {
  id: string;
  type: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  /** Fechado e salvo: fica fora da mesa, reabre pelo menu do tipo. */
  closed: boolean;
  data: T;
  updatedAt: number;
}

/** Definição de um tipo de widget. Registrar um tipo novo é chamar registerWidget(def). */
export interface WidgetDef<T = any> {
  type: string;
  name: string;
  icon: string;
  size: { w: number; h: number };
  min: { w: number; h: number };
  create(): T;
  component: Component<{ data: T; widget: WidgetRec<T> }>;
  /** Estilo extra aplicado à moldura (ex.: cor da nota adesiva). */
  frameStyle?(data: T): string;
  /** Extensão: código e metadados usados pelo ambiente isolado. */
  ext?: { id: string; name: string; code: string };
  /** Extensão ainda não aprovada: limite de widgets abertos (0 = sem limite). */
  maxOpen?: number;
}

export type Role = 'reader' | 'user' | 'reviewer' | 'admin';

export const ROLE_LABEL: Record<Role, string> = {
  reader: 'Leitor',
  user: 'Usuário',
  reviewer: 'Avaliador',
  admin: 'Administrador'
};

export const ROLE_HELP: Record<Role, string> = {
  reader: 'Usa a mesa só neste dispositivo; o servidor não aceita gravações.',
  user: 'Guarda a mesa na conta e a acessa de qualquer dispositivo.',
  reviewer: 'Como o usuário, e ainda avalia as extensões enviadas.',
  admin: 'Como o avaliador, e ainda define papéis e vê a auditoria.'
};

/** Onde a mesa é guardada. */
export interface Backend {
  kind: 'local' | 'server';
  load(): Promise<WidgetRec[]>;
  save(w: WidgetRec): Promise<void>;
  remove(id: string): Promise<void>;
}
