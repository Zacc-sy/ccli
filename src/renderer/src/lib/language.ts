export const REPLY_LANGUAGE_INSTRUCTION =
  '请始终使用简体中文回复。代码、命令、专有名词保持原样。'

export function isReplyLanguageInstruction(text: string): boolean {
  return text.trim() === REPLY_LANGUAGE_INSTRUCTION
}
