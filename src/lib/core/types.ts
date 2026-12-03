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
  /**
   * Já tem uma versão salva: fechar só guarda (sem perguntar), e a exclusão definitiva
   * acontece apenas pela lixeira do menu de salvos.
   */
  kept: boolean;
  data: T;
  updatedAt: number;
  /** Chave da mesa do widget. Para um permanente, a mesa de origem. */
  desk: string;
  /** Aparece em todas as mesas (na posição da origem, ou no ajuste de cada mesa). */
  permanent: boolean;
  /** Permanente: mesas onde foi fechado e por isso fica oculto. */
  hiddenIn: string[];
  /** Permanente: posição e tamanho próprios em cada mesa que não é a de origem. */
  places: Record<string, Place>;
  /** Chaves dos widgets que este cita (recalculadas a cada gravação). */
  mentions: string[];
  /** Removido, mas ainda citado: fica só o nome, para mostrar "widget removido". */
  gone: boolean;
  /** Herdeiro de um widget removido: as citações passam a apontar para ele. */
  heir: string;
  /**
   * Destacado da mesa (0.7.0): fica na camada global, por cima de qualquer mesa, na posição
   * guardada em `data.globalAt` (relativa à área visível). `desk` continua sendo a mesa de
   * onde saiu.
   */
  global: boolean;
  /** Barra de ferramentas escondida (só nos tipos que têm barra; o cabeçalho fica sempre). */
  toolsHidden: boolean;
}

/** Posição, tamanho e ordem de empilhamento de um widget numa mesa. */
export interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
}

/** Uma mesa. `id` é a chave da mesa dentro da conta. */
/**
 * Aparência própria de uma mesa (0.8.0, M4). Campo ausente = o da conta.
 * - theme: id do tema ("auto" ou de um tema pronto ou próprio);
 * - bg: fundo em HEX, ou null para o fundo do tema;
 * - grid: mostrar a grade.
 */
export interface DeskLook {
  theme?: string;
  bg?: string | null;
  grid?: boolean;
}

export interface DeskRec {
  id: string;
  name: string;
  order: number;
  updatedAt: number;
  look?: DeskLook;
}

/** Chave fixa da mesa principal, que não pode ser excluída. */
export const MAIN_DESK = 'principal';

/** Definição de um tipo de widget. Registrar um tipo novo é chamar registerWidget(def). */
export interface WidgetDef<T = any> {
  type: string;
  name: string;
  icon: string;
  size: { w: number; h: number };
  min: { w: number; h: number };
  create(): T;
  /** `readonly`: numa mesa compartilhada comigo (só leitura). */
  component: Component<{ data: T; widget: WidgetRec<T>; readonly?: boolean }>;
  /** Estilo extra aplicado à moldura (ex.: cor da nota adesiva). */
  frameStyle?(data: T): string;
  /** Extensão: código e metadados usados pelo ambiente isolado. */
  ext?: { id: string; name: string; code: string };
  /** Extensão ainda não aprovada: limite de widgets abertos (0 = sem limite). */
  maxOpen?: number;
  /** O tipo tem barra de ferramentas que pode ser escondida (botão no cabeçalho). */
  tools?: boolean;
  /** Botão "Maximizar" no cabeçalho: ocupa a área visível da mesa (sem fixar o widget). */
  maximizable?: boolean;
  /**
   * Tipo antigo, mantido só para os widgets que já existem: some do menu "+" para criação
   * nova (ex.: Bibliografia, que virou painel global na 0.7.0).
   */
  legacy?: boolean;
  /**
   * Pode ser destacado da mesa para a camada global (PDF e Leitura). Conta no limite de
   * leitores destacados.
   */
  globalizable?: boolean;
  /** Grupo no menu "+". */
  group?: WidgetGroup;
  /** Número mostrado num selo antes do título (ex.: tarefas abertas). null esconde o selo. */
  badge?(data: T): number | null;
  /** Descrição do selo, para leitores de tela e dica ao passar o mouse. */
  badgeLabel?: string;
  /**
   * Campos de `data` que o próprio widget altera sozinho ao abrir e que não contam como
   * alteração do usuário (ex.: a data do dia no cronômetro).
   */
  volatile?: string[];
  /**
   * Atualiza dados gravados por versões anteriores do tipo (ex.: texto puro que virou
   * texto rico). Devolve os dados novos, ou null quando não há nada a mudar.
   */
  migrate?(data: any): T | null;
  /** O conteúdo em HTML, usado em "Copiar como WhatsApp" e "Copiar como Markdown". */
  toHtml?(data: T): string;
}

export type WidgetGroup = 'escrita' | 'memoria' | 'organizacao' | 'ext';

export const GROUP_LABEL: Record<WidgetGroup, string> = {
  escrita: 'Escrita',
  memoria: 'Memorização',
  organizacao: 'Organização e foco',
  ext: 'Extensões'
};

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
