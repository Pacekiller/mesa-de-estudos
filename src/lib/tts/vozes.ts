/**
 * Vozes do sistema e privacidade (P2 LGPD/GDPR).
 *
 * Uma voz com localService === false é sintetizada pela internet: o navegador envia o texto
 * lido ao fornecedor da voz (vozes "Google" do Chrome, vozes "Online (Natural)" do Edge etc.).
 * Por padrão a Mesa só usa vozes locais; as online só entram depois de a pessoa desligar
 * "Só vozes locais" e confirmar o aviso.
 */
export type SysVoice = Pick<SpeechSynthesisVoice, 'voiceURI' | 'name' | 'localService'>;

export const isOnlineVoice = (v: SysVoice) => v.localService === false;

/** Vozes que podem aparecer e ser usadas. */
export function allowedVoices<T extends SysVoice>(list: T[], onlyLocal: boolean): T[] {
  return onlyLocal ? list.filter((v) => !isOnlineVoice(v)) : list;
}

/** Voz para ler: a escolhida, se permitida; senão a primeira local; senão (com online liberada) a primeira. */
export function pickVoice<T extends SysVoice>(list: T[], want: string, onlyLocal: boolean): T | undefined {
  const ok = allowedVoices(list, onlyLocal);
  return ok.find((v) => v.voiceURI === want) ?? ok.find((v) => !isOnlineVoice(v)) ?? ok[0];
}

/** Rótulo do seletor: avisa quando a voz envia o texto pela internet. */
export const voiceOptionLabel = (v: SysVoice) => (isOnlineVoice(v) ? `${v.name} · online (envia o texto)` : v.name);

export const ONLINE_VOICE_WARNING =
  'As vozes online do navegador ou do sistema (por exemplo, as vozes "Google" do Chrome e as vozes "Online" do Edge) enviam o texto lido ao fornecedor da voz (Google ou Microsoft), que o trata segundo a política dele. A voz neural da Mesa e as vozes locais leem sem enviar nada. Liberar as vozes online neste dispositivo?';
