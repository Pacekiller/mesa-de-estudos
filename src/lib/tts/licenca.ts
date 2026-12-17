/**
 * Licença da voz neural (P3 LGPD/GDPR, item 19).
 *
 * Os modelos Phonon 40M da Gradium são CC BY-NC 4.0: não permitem uso comercial. Um servidor
 * marcado como comercial pelo Administrador (mesa_settings.commercial) desliga a voz neural
 * para as contas dele, e a leitura em voz alta fica só com as vozes locais do sistema. Sem
 * servidor (modo local) a escolha é da pessoa, que baixou ou importou o modelo por conta própria.
 */
export const PHONON_ATTRIBUTION = {
  model: 'Phonon 40M',
  author: 'Gradium',
  license: 'CC BY-NC 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-nc/4.0/deed.pt-br',
  modelUrl: 'https://huggingface.co/gradium/phonon-40m-pt',
  voices: 'catálogo gradium/phonon-voices (Apache 2.0)'
} as const;

export const PHONON_NOTICE = `Voz neural: modelos ${PHONON_ATTRIBUTION.model} da ${PHONON_ATTRIBUTION.author}, licença ${PHONON_ATTRIBUTION.license} (uso não comercial); vozes do ${PHONON_ATTRIBUTION.voices}.`;

export const COMMERCIAL_NOTICE =
  'Este servidor é de uso comercial: a voz neural Phonon (licença CC BY-NC 4.0, não comercial) está desligada. A leitura usa as vozes locais do sistema.';

export type Engine = 'neural' | 'system';

/** A voz neural pode ser usada? Só não pode numa conta de servidor comercial. */
export function neuralAllowed(cfg: { commercial?: boolean } | null | undefined, mode: string): boolean {
  return !(mode === 'server' && cfg?.commercial === true);
}

/** Motor que vale de fato: num servidor comercial, sempre a voz do sistema. */
export function effectiveEngine(want: Engine, allowed: boolean): Engine {
  return allowed ? want : 'system';
}
