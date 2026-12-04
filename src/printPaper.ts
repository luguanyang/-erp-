export const PAPER_WIDTH_MM = 241.3
export const DEFAULT_PAPER_LENGTH_MM = 279.4
export const PAPER_LENGTH_MIN_MM = 250
export const PAPER_LENGTH_MAX_MM = 320
/**
 * 默认左右内边距（mm）。EPSON LQ-615KII 在 241.3×279.4mm 表单下实测
 * 左不可打印 13.12mm、右不可打印 19.9mm，取 20.5mm 让内容落进可打印区，
 * 避免备注列在纸上被裁。其他机型/驱动可用工具栏覆盖。
 */
export const DEFAULT_SIDE_PADDING_MM = 20.5
export const SIDE_PADDING_MIN_MM = 2
export const SIDE_PADDING_MAX_MM = 25
/** 打印方式：sheet=一页 3 格（一张整纸）；cell=一页 1 格（按格走纸，省纸）。 */
export type VoucherPrintMode = 'sheet' | 'cell'
export const DEFAULT_PRINT_MODE: VoucherPrintMode = 'sheet'
export const CELL_MODE_CLASS = 'voucher-cell-mode'

const PAPER_LENGTH_KEY = 'jgft_voucher_paper_length_mm'
const CELL_PITCH_KEY = 'jgft_voucher_cell_pitch_mm'
const FIRST_SHEET_OFFSET_KEY = 'jgft_voucher_first_sheet_offset_mm'
const SIDE_PADDING_KEY = 'jgft_voucher_side_padding_mm'
const PRINT_MODE_KEY = 'jgft_voucher_print_mode'
const PAPER_STYLE_ID = 'jgft-paper-size'

export function clampPaperLengthMm(value: number) {
  const safe = Number.isFinite(value) ? value : DEFAULT_PAPER_LENGTH_MM
  const clamped = Math.max(
    PAPER_LENGTH_MIN_MM,
    Math.min(PAPER_LENGTH_MAX_MM, safe),
  )
  return Math.round(clamped * 10) / 10
}

export function readPaperLengthMm() {
  try {
    return clampPaperLengthMm(
      Number.parseFloat(localStorage.getItem(PAPER_LENGTH_KEY) || ''),
    )
  } catch {
    return DEFAULT_PAPER_LENGTH_MM
  }
}

/** 单格高度（打印出来的格距）。0/未设置 = 按纸张长度 ÷ 3 自动。 */
export function readCellPitchMm() {
  try {
    const value = Number.parseFloat(localStorage.getItem(CELL_PITCH_KEY) || '')
    if (!Number.isFinite(value) || value <= 0) return 0
    return Math.round(Math.max(60, Math.min(130, value)) * 10) / 10
  } catch {
    return 0
  }
}

export function saveCellPitchMm(value: number) {
  const next = Math.round(Math.max(60, Math.min(130, Number(value) || 0)) * 10) / 10
  try {
    localStorage.setItem(CELL_PITCH_KEY, String(next))
  } catch {
    // Local storage may be unavailable in private browsing.
  }
  return next
}

/** 只作用于第 1 张纸的额外位移（mm，正数=下移），用于抵消"第一张纸相位差"。 */
export function readFirstSheetOffsetMm() {
  try {
    const value = Number.parseFloat(
      localStorage.getItem(FIRST_SHEET_OFFSET_KEY) || '0',
    )
    if (!Number.isFinite(value)) return 0
    return Math.round(Math.max(-30, Math.min(30, value)) * 10) / 10
  } catch {
    return 0
  }
}

export function saveFirstSheetOffsetMm(value: number) {
  const next = Math.round(Math.max(-30, Math.min(30, Number(value) || 0)) * 10) / 10
  try {
    localStorage.setItem(FIRST_SHEET_OFFSET_KEY, String(next))
  } catch {
    // Local storage may be unavailable in private browsing.
  }
  return next
}

/** 凭证格左右内边距（mm）：纸上左右被裁时调大，把内容收进打印机可打印区。 */
export function readSidePaddingMm() {
  try {
    const value = Number.parseFloat(localStorage.getItem(SIDE_PADDING_KEY) || '')
    if (!Number.isFinite(value)) return DEFAULT_SIDE_PADDING_MM
    return (
      Math.round(
        Math.max(SIDE_PADDING_MIN_MM, Math.min(SIDE_PADDING_MAX_MM, value)) * 2,
      ) / 2
    )
  } catch {
    return DEFAULT_SIDE_PADDING_MM
  }
}

export function saveSidePaddingMm(value: number) {
  const safe = Number(value) || DEFAULT_SIDE_PADDING_MM
  const next =
    Math.round(
      Math.max(SIDE_PADDING_MIN_MM, Math.min(SIDE_PADDING_MAX_MM, safe)) * 2,
    ) / 2
  try {
    localStorage.setItem(SIDE_PADDING_KEY, String(next))
  } catch {
    // Local storage may be unavailable in private browsing.
  }
  return next
}

export function readPrintMode(): VoucherPrintMode {
  try {
    return localStorage.getItem(PRINT_MODE_KEY) === 'cell' ? 'cell' : 'sheet'
  } catch {
    return DEFAULT_PRINT_MODE
  }
}

export function savePrintMode(value: VoucherPrintMode) {
  const next: VoucherPrintMode = value === 'cell' ? 'cell' : 'sheet'
  try {
    localStorage.setItem(PRINT_MODE_KEY, next)
  } catch {
    // Local storage may be unavailable in private browsing.
  }
  return next
}

/** 当前单格高度（mm）：显式格距优先，否则按纸张长度 ÷ 3。 */
export function resolveCellHeightMm(lengthMm: number, cellPitchMm = 0) {
  const length = clampPaperLengthMm(lengthMm)
  return cellPitchMm > 0
    ? Math.round(cellPitchMm * 10000) / 10000
    : Math.round((length / 3) * 10000) / 10000
}

/**
 * Applies the paper length to the whole app: the `@page` size cannot read CSS
 * variables, so the rule is injected at runtime, while the sheet/cell heights
 * are handed to CSS through custom properties.
 */
export function applyPaperLength(
  lengthMm: number,
  cellPitchMm = 0,
  mode: VoucherPrintMode = DEFAULT_PRINT_MODE,
) {
  const length = clampPaperLengthMm(lengthMm)
  const cell = resolveCellHeightMm(length, cellPitchMm)
  // 按格打印：一页就是一格，页长必须等于格高，驱动表单也要是同样长度。
  const pageHeight = mode === 'cell' ? cell : length

  let style = document.getElementById(PAPER_STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = PAPER_STYLE_ID
    document.head.appendChild(style)
  }
  style.textContent = [
    '@media print {',
    `  @page { size: ${PAPER_WIDTH_MM}mm ${pageHeight}mm; margin: 0; }`,
    '}',
  ].join('\n')

  const root = document.documentElement
  root.style.setProperty('--voucher-paper-height', `${length}mm`)
  root.style.setProperty('--voucher-cell-height', `${cell}mm`)
  root.classList.toggle(CELL_MODE_CLASS, mode === 'cell')

  try {
    localStorage.setItem(PAPER_LENGTH_KEY, String(length))
  } catch {
    // Local storage may be unavailable in private browsing.
  }

  return { lengthMm: length, cellHeightMm: cell, mode }
}

/** 按本机保存的设置（纸张长度 / 格距 / 打印方式）重新应用纸张与分页。 */
export function applyVoucherPaperSettings() {
  return applyPaperLength(readPaperLengthMm(), readCellPitchMm(), readPrintMode())
}
