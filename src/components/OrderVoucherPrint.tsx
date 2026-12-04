import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { Button, InputNumber, Segmented, Space } from 'antd'
import { CloseOutlined, PrinterOutlined } from '@ant-design/icons'
import { mergeVoucherTemplate } from '../printTemplateDefaults'
import {
  applyPaperLength,
  clampPaperLengthMm,
  readCellPitchMm,
  readFirstSheetOffsetMm,
  readPaperLengthMm,
  readPrintMode,
  readSidePaddingMm,
  resolveCellHeightMm,
  saveCellPitchMm,
  saveFirstSheetOffsetMm,
  savePrintMode,
  saveSidePaddingMm,
  DEFAULT_SIDE_PADDING_MM,
  PAPER_LENGTH_MAX_MM,
  PAPER_LENGTH_MIN_MM,
  PAPER_WIDTH_MM,
  type VoucherPrintMode,
} from '../printPaper'
import type {
  OrderVoucherGroup,
  OrderVoucherLine,
  PrintTemplate,
  VoucherLabels,
  VoucherSizes,
  VoucherSpacing,
} from '../types'

interface OrderVoucherPrintProps {
  open: boolean
  groups: OrderVoucherGroup[]
  template?: PrintTemplate
  onClose: () => void
  onEditItemRemark?: (target: OrderVoucherRemarkTarget) => void
}

export interface OrderVoucherRemarkTarget {
  orderNo: string
  productId: string
  productName: string
  remark: string
}

export interface OrderVoucherPageData {
  orderNo: string
  status: '已下单' | '已取消'
  storeName: string
  time: string
  itemCount: number
  operator: string
  orderRemark: string
  logs: OrderVoucherLine[]
  groupQty: number
  groupAmount: number
  pageIndex: number
  pageCount: number
}

type VoucherStyle = CSSProperties & {
  '--voucher-header-size'?: string
  '--voucher-title-size'?: string
  '--voucher-no-size'?: string
  '--voucher-meta-size'?: string
  '--voucher-table-head-size'?: string
  '--voucher-table-body-size'?: string
  '--voucher-table-total-size'?: string
  '--voucher-sign-size'?: string
  '--voucher-footer-size'?: string
  '--voucher-title-gap'?: string
  '--voucher-meta-gap'?: string
  '--voucher-row-height'?: string
  '--voucher-cell-padding'?: string
  '--voucher-line-height'?: number
  '--voucher-sign-gap'?: string
  '--voucher-calibration-top'?: string
  '--voucher-side-padding'?: string
  '--voucher-first-offset'?: string
}

const ITEMS_PER_PAGE = 5
const VOUCHERS_PER_SHEET = 3
const CALIBRATION_SHEET_COUNT = 3
const PRINT_SAFETY_MM = 1.5
const MIN_FIT_SCALE = 0.5
const CALIBRATION_MIN_MM = -40
const CALIBRATION_MAX_MM = 10
const CSS_PX_PER_MM = 96 / 25.4
const PRINT_CALIBRATION_KEY = 'jgft_voucher_print_top_calibration_mm'
const PAPER_FORM_LABEL = '复写 9.5 x 11 英寸'

type PrintBrowserKind = 'chromium' | 'firefox' | 'safari' | 'unknown'

const PRINT_BROWSER_HINTS: Record<PrintBrowserKind, string> = {
  chromium: '当前将使用 Chrome/Edge 浏览器打印预览，请在预览中选择打印机。',
  firefox: '当前将使用 Firefox 浏览器打印预览，请在预览中选择打印机。',
  safari: '当前浏览器可能打开系统打印窗口，这是浏览器限制，建议优先使用 Chrome/Edge。',
  unknown: '当前浏览器将打开自身的打印窗口，请在打印窗口中确认打印机和纸张。',
}

function detectPrintBrowser(): PrintBrowserKind {
  const userAgent = navigator.userAgent
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'safari'
  if (/Firefox|FxiOS/i.test(userAgent)) return 'firefox'
  if (/Edg|Chrome|CriOS/i.test(userAgent)) return 'chromium'
  if (/Safari/i.test(userAgent)) return 'safari'
  return 'unknown'
}

function readPrintCalibration() {
  try {
    const value = Number.parseFloat(
      localStorage.getItem(PRINT_CALIBRATION_KEY) || '0',
    )
    if (!Number.isFinite(value)) return 0
    return Math.max(CALIBRATION_MIN_MM, Math.min(CALIBRATION_MAX_MM, Math.round(value * 2) / 2))
  } catch {
    return 0
  }
}

function chunk<T>(items: T[], size: number) {
  const result: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size))
  }
  return result
}

function resolveTemplate(template?: PrintTemplate) {
  const resolved = mergeVoucherTemplate(template)
  const labels = resolved.voucherLabels as VoucherLabels
  const sizes = resolved.voucherSizes as VoucherSizes
  const spacing = resolved.voucherSpacing as VoucherSpacing
  return { labels, sizes, spacing }
}

function round3(value: number) {
  return Math.round(value * 1000) / 1000
}

function voucherStyle(
  template: PrintTemplate | undefined,
  calibrationMm: number,
  scale = 1,
  sidePaddingMm = DEFAULT_SIDE_PADDING_MM,
): VoucherStyle {
  const { sizes, spacing } = resolveTemplate(template)
  return {
    '--voucher-header-size': `${round3(sizes.header * scale)}pt`,
    '--voucher-title-size': `${round3(sizes.title * scale)}pt`,
    '--voucher-no-size': `${round3(sizes.no * scale)}pt`,
    '--voucher-meta-size': `${round3(sizes.meta * scale)}pt`,
    '--voucher-table-head-size': `${round3(sizes.tableHead * scale)}pt`,
    '--voucher-table-body-size': `${round3(sizes.tableBody * scale)}pt`,
    '--voucher-table-total-size': `${round3(sizes.tableTotal * scale)}pt`,
    '--voucher-sign-size': `${round3(sizes.sign * scale)}pt`,
    '--voucher-footer-size': `${round3(sizes.footer * scale)}pt`,
    '--voucher-title-gap': `${round3(spacing.titleGap * scale)}mm`,
    '--voucher-meta-gap': `${round3(spacing.metaGap * scale)}mm`,
    '--voucher-row-height': `${round3(spacing.rowHeight * scale)}mm`,
    '--voucher-cell-padding': `${round3(spacing.cellPadding * scale)}mm`,
    '--voucher-line-height': spacing.lineHeight,
    '--voucher-sign-gap': `${round3(spacing.signGap * scale)}mm`,
    '--voucher-calibration-top': `${calibrationMm}mm`,
    '--voucher-side-padding': `${sidePaddingMm}mm`,
  }
}

interface OrderVoucherPageProps {
  page: OrderVoucherPageData
  template?: PrintTemplate
  calibrationMm?: number
  sidePaddingMm?: number
  onEditItemRemark?: (target: OrderVoucherRemarkTarget) => void
}

const CALIBRATION_TICKS_MM = [10, 20, 30, 40, 50, 60, 70, 80, 90]

interface VoucherCalibrationPageProps {
  index: number
  calibrationMm: number
  cellPitchMm: number
  firstSheetOffsetMm: number
  sidePaddingMm: number
  paperLabel: string
}

function VoucherCalibrationPage({
  index,
  calibrationMm,
  cellPitchMm,
  firstSheetOffsetMm,
  sidePaddingMm,
  paperLabel,
}: VoucherCalibrationPageProps) {
  return (
    <div
      className="stock-voucher-page stock-voucher-calib"
      style={
        { '--voucher-calibration-top': `${calibrationMm}mm` } as VoucherStyle
      }
    >
      <div className="stock-voucher-calib-inner">
        <span className="stock-voucher-calib-index">第 {index} 格</span>
        <span className="stock-voucher-calib-note">
          顶部校准 {calibrationMm}mm · 首页补偿 {firstSheetOffsetMm}mm · 格距 {cellPitchMm}mm ·
          左右边距 {sidePaddingMm}mm · 纸张 {paperLabel}
        </span>
        <span className="stock-voucher-calib-hint">
          本格顶部粗黑条若被网址、日期或页码压住、或上方另有一条页眉，说明本次打印没走静默打印、
          或打印对话框的页边距不是 0。
        </span>
        <span className="stock-voucher-calib-hint">
          量法：① 纸上连续 10 条孔线总长 ÷ 9 = P；② 第 1 格与第 3 格格顶黑条距离 ÷ 2 = Q；
          ③ 若 Q &gt; P，把“纸张长度”设为 3P 后重测。
        </span>
        <span className="stock-voucher-calib-hint">
          整体偏移：尺子量“格顶黑条”到它上方最近那条孔线的距离 N（黑条在孔线下方时 N 为正），
          把工具栏“顶部校准”填成 −N 即可整体上移；填正数则整体下移。
        </span>
      </div>
      <div className="stock-voucher-calib-ticks" aria-hidden="true">
        {CALIBRATION_TICKS_MM.map((mm) => (
          <span
            key={mm}
            className="stock-voucher-calib-tick"
            style={{ top: `${mm}mm` }}
          >
            <em>{mm}mm</em>
          </span>
        ))}
        <span className="stock-voucher-calib-origin">
          <em>正文起点</em>
        </span>
      </div>
    </div>
  )
}

export function OrderVoucherPage({
  page,
  template,
  calibrationMm = 0,
  sidePaddingMm = DEFAULT_SIDE_PADDING_MM,
  onEditItemRemark,
}: OrderVoucherPageProps) {
  const { labels } = resolveTemplate(template)
  const isLastPage = page.pageIndex === page.pageCount - 1
  const pageRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [fitScale, setFitScale] = useState(1)

  useLayoutEffect(() => {
    const pageElement = pageRef.current
    const contentElement = contentRef.current
    if (!pageElement || !contentElement) return

    let cancelled = false
    const applyScale = (scale: number) => {
      const nextStyle = voucherStyle(template, calibrationMm, scale, sidePaddingMm)
      Object.entries(nextStyle).forEach(([key, value]) => {
        pageElement.style.setProperty(key, String(value))
      })
    }

    // The content box is always stretched to the cell height by
    // `min-height: 100%`, so it cannot be used as the overflow signal.
    // Measure the natural height with the stretch removed instead.
    const measureNaturalHeight = () => {
      const previousMinHeight = contentElement.style.minHeight
      contentElement.style.minHeight = '0'
      const naturalHeight = contentElement.scrollHeight
      contentElement.style.minHeight = previousMinHeight
      return naturalHeight
    }

    const updateScale = () => {
      if (cancelled) return
      const style = window.getComputedStyle(pageElement)
      const paddingTop = Number.parseFloat(style.paddingTop) || 0
      const paddingBottom = Number.parseFloat(style.paddingBottom) || 0
      const availableHeight =
        pageElement.getBoundingClientRect().height -
        paddingTop -
        paddingBottom -
        PRINT_SAFETY_MM * CSS_PX_PER_MM
      if (availableHeight <= 0) return

      // Fit by shrinking the real font/spacing variables. A transform would
      // leave the layout box overflowing the paper cell, which paginates
      // differently across print engines.
      let scale = 1
      applyScale(scale)
      let contentHeight = measureNaturalHeight()
      for (let attempt = 0; attempt < 6; attempt += 1) {
        if (contentHeight <= availableHeight || scale <= MIN_FIT_SCALE) break
        const next = Math.max(
          MIN_FIT_SCALE,
          Math.floor(((scale * availableHeight) / contentHeight) * 1000) / 1000,
        )
        if (next >= scale) break
        scale = next
        applyScale(scale)
        contentHeight = measureNaturalHeight()
      }

      setFitScale((current) =>
        Math.abs(current - scale) > 0.001 ? scale : current,
      )
    }

    updateScale()
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(updateScale)
    observer?.observe(pageElement)
    window.addEventListener('resize', updateScale)
    window.addEventListener('beforeprint', updateScale)
    void document.fonts?.ready.then(updateScale)

    return () => {
      cancelled = true
      observer?.disconnect()
      window.removeEventListener('resize', updateScale)
      window.removeEventListener('beforeprint', updateScale)
    }
  }, [page, template, calibrationMm, sidePaddingMm])

  return (
    <div
      ref={pageRef}
      className="stock-voucher-page"
      style={voucherStyle(template, calibrationMm, fitScale, sidePaddingMm)}
    >
      <div
        ref={contentRef}
        className="stock-voucher-content"
        data-fit-scale={fitScale.toFixed(3)}
      >
        <div className="stock-voucher-title-row">
          <h2 className="stock-voucher-title">{template?.titleText || '订货单'}</h2>
          <span className="stock-voucher-no">
            No: {page.orderNo}
            {page.pageCount > 1 ? `  ${page.pageIndex + 1}/${page.pageCount}` : ''}
          </span>
        </div>
        <div className="stock-voucher-meta">
          <span>{labels.store}：{page.storeName || '-'}</span>
          <span>{labels.time}：{page.time || '-'}</span>
          <span>{labels.itemCount}：{page.itemCount}</span>
        </div>
        <table className="stock-voucher-table">
          <thead>
            <tr>
              <th className="stock-voucher-col-index">{labels.index}</th>
              <th>{labels.product}</th>
              <th className="stock-voucher-col-unit">{labels.unit}</th>
              <th className="stock-voucher-col-qty">{labels.qty}</th>
              <th className="stock-voucher-col-price">{labels.price}</th>
              <th className="stock-voucher-col-amount">{labels.amount}</th>
              <th>{labels.remark}</th>
            </tr>
          </thead>
          <tbody>
            {page.logs.map((log, index) => {
              const legacyRemark =
                index === 0 && !log.remark ? page.orderRemark : ''
              const displayRemark = log.remark || legacyRemark
              const canEditRemark =
                page.status === '已下单' && !!onEditItemRemark
              return (
                <tr key={log.id || `${page.orderNo}-${index}`}>
                <td className="stock-voucher-center">
                  {page.pageIndex * ITEMS_PER_PAGE + index + 1}
                </td>
                <td>
                  {log.productName}
                  {log.spec ? `（${log.spec}）` : ''}
                </td>
                <td className="stock-voucher-center">{log.unit || '件'}</td>
                <td className="stock-voucher-center">{Number(log.qty || 0)}</td>
                <td className="stock-voucher-right">
                  {Number(log.price || 0).toFixed(2)}
                </td>
                <td className="stock-voucher-right">
                  {Number(log.amount || 0).toFixed(2)}
                </td>
                  <td className="stock-voucher-remark-cell">
                    <span
                      className={
                        legacyRemark
                          ? 'stock-voucher-remark-text stock-voucher-remark-legacy'
                          : 'stock-voucher-remark-text'
                      }
                    >
                      {legacyRemark ? `订单备注：${legacyRemark}` : displayRemark || '-'}
                    </span>
                    {canEditRemark ? (
                      <button
                        type="button"
                        className="stock-voucher-remark-action"
                        onClick={() =>
                          onEditItemRemark?.({
                            orderNo: page.orderNo,
                            productId: log.productId,
                            productName: log.productName,
                            remark: log.remark || '',
                          })
                        }
                      >
                        {log.remark ? '修改' : '添加备注'}
                      </button>
                    ) : null}
                  </td>
                </tr>
              )
            })}
            {Array.from(
              { length: Math.max(0, ITEMS_PER_PAGE - page.logs.length) },
              (_, index) => (
                <tr
                  className="stock-voucher-empty-row"
                  key={`empty-${page.orderNo}-${page.pageIndex}-${index}`}
                  aria-hidden="true"
                >
                  <td className="stock-voucher-center">&#160;</td>
                  <td>&#160;</td>
                  <td className="stock-voucher-center">&#160;</td>
                  <td className="stock-voucher-center">&#160;</td>
                  <td className="stock-voucher-right">&#160;</td>
                  <td className="stock-voucher-right">&#160;</td>
                  <td>&#160;</td>
                </tr>
              ),
            )}
          </tbody>
          {isLastPage ? (
            <tfoot>
              <tr>
                <td colSpan={3} className="stock-voucher-total-label">
                  {labels.total}
                </td>
                <td className="stock-voucher-center">{page.groupQty}</td>
                <td />
                <td className="stock-voucher-right">{page.groupAmount.toFixed(2)}</td>
                <td />
              </tr>
            </tfoot>
          ) : null}
        </table>
        <div className="stock-voucher-sign">
          <span>{labels.signStore}：________</span>
          <span>{labels.signWarehouse}：________</span>
          <span>{labels.signChecker}：________</span>
          <span>{labels.signMaker}：{page.operator || '________'}</span>
        </div>
      </div>
    </div>
  )
}

export default function OrderVoucherPrint({
  open,
  groups,
  template,
  onClose,
  onEditItemRemark,
}: OrderVoucherPrintProps) {
  const [printBrowser] = useState<PrintBrowserKind>(() => detectPrintBrowser())
  const [printCalibrationMm, setPrintCalibrationMm] = useState(readPrintCalibration)
  const [paperLengthMm, setPaperLengthMm] = useState(readPaperLengthMm)
  const [cellPitchMm, setCellPitchMm] = useState(() => {
    const stored = readCellPitchMm()
    if (stored > 0) return stored
    return Math.round((readPaperLengthMm() / 3) * 10) / 10
  })
  // 是否手填过「格距」：没填过时按 纸张长度 ÷ 3 精确派生（93.1333），填过才用填的值。
  const [cellPitchCustom, setCellPitchCustom] = useState(() => readCellPitchMm() > 0)
  const [printMode, setPrintMode] = useState<VoucherPrintMode>(readPrintMode)
  const [firstSheetOffsetMm, setFirstSheetOffsetMm] = useState(
    readFirstSheetOffsetMm,
  )
  const [sidePaddingMm, setSidePaddingMm] = useState(readSidePaddingMm)
  const [printingCalibration, setPrintingCalibration] = useState(false)

  useEffect(() => {
    // 按格打印时页长必须等于格高，且忽略「格距」——直接按纸张长度 ÷ 3 派生。
    applyPaperLength(
      paperLengthMm,
      printMode === 'cell' || !cellPitchCustom ? 0 : cellPitchMm,
      printMode,
    )
  }, [paperLengthMm, cellPitchMm, cellPitchCustom, printMode])

  useEffect(() => {
    try {
      localStorage.setItem(PRINT_CALIBRATION_KEY, String(printCalibrationMm))
    } catch {
      // Local storage may be unavailable in private browsing.
    }
  }, [printCalibrationMm])

  useEffect(() => {
    if (!printingCalibration) return
    let secondFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        window.print()
        setPrintingCalibration(false)
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
    }
  }, [printingCalibration])

  if (!open) return null

  const paperLabel = `${PAPER_FORM_LABEL}（${PAPER_WIDTH_MM}×${paperLengthMm}mm）`
  const pages = groups.flatMap((group) => {
    const chunks = chunk(group.logs, ITEMS_PER_PAGE)
    const groupQty = group.logs.reduce(
      (sum, log) => sum + Number(log.qty || 0),
      0,
    )
    const groupAmount = group.logs.reduce(
      (sum, log) => sum + Number(log.amount || 0),
      0,
    )
    return chunks.map((logs, pageIndex) => ({
      ...group,
      logs,
      groupQty,
      groupAmount,
      pageIndex,
      pageCount: chunks.length,
    }))
  })
  // 按格打印：一格就是一页（不再把 3 格凑成一张纸、也不补空白格）。
  const perSheet = printMode === 'cell' ? 1 : VOUCHERS_PER_SHEET
  const sheets = chunk(pages, perSheet).map((sheetPages) => [
    ...sheetPages,
    ...Array<null>(Math.max(0, perSheet - sheetPages.length)).fill(null),
  ])
  return createPortal(
    <div className="stock-voucher-overlay">
      <div className="stock-voucher-toolbar">
        <div className="stock-voucher-toolbar-head">
          <div className="stock-voucher-toolbar-title">
            <strong>订单凭证</strong>
            <span className="stock-voucher-toolbar-desc">
              共 {groups.length} 张订单，{pages.length} 张凭证，{sheets.length} 张纸；
              每张纸三等分，每格一张订货单
            </span>
          </div>
          <Space>
            <Button
              type="primary"
              icon={<PrinterOutlined />}
              onClick={() => window.print()}
            >
              打印凭证
            </Button>
            <Button onClick={() => setPrintingCalibration(true)}>打印自检页</Button>
            <Button icon={<CloseOutlined />} onClick={onClose}>
              关闭
            </Button>
          </Space>
        </div>
        <div className="stock-voucher-print-guide">
            <span className="stock-voucher-print-guide-title">本机打印设置</span>
            <span>{PRINT_BROWSER_HINTS[printBrowser]}</span>
            <span>
              打印机 EPSON LQ-615KII · 纸张 {paperLabel} · 纵向 · 缩放 100% ·
              关闭“适合页面” · 关闭页眉页脚
            </span>
            <span>
              免对话框打印：用桌面“凭证打印”快捷方式（带 --kiosk-printing）打开后台，
              点打印会直接出纸，且不会出现网址、日期、页码页眉。
            </span>
            <label className="stock-voucher-calibration">
              顶部校准
              <InputNumber
                size="small"
                min={CALIBRATION_MIN_MM}
                max={CALIBRATION_MAX_MM}
                step={0.5}
                precision={1}
                value={printCalibrationMm}
                onChange={(value) =>
                  setPrintCalibrationMm(
                    Math.max(
                      CALIBRATION_MIN_MM,
                      Math.min(CALIBRATION_MAX_MM, Number(value) || 0),
                    ),
                  )
                }
                style={{ width: 76 }}
              />
              mm（负数=整体上移）
              <Button
                type="link"
                size="small"
                onClick={() => setPrintCalibrationMm(0)}
              >
                重置
              </Button>
            </label>
            <label className="stock-voucher-calibration">
              打印方式
              <Segmented
                size="small"
                value={printMode}
                onChange={(value) => {
                  setPrintMode(savePrintMode(value as VoucherPrintMode))
                }}
                options={[
                  { value: 'sheet', label: '按张（3 格/页）' },
                  { value: 'cell', label: '按格（1 格/页）' },
                ]}
              />
              {printMode === 'cell'
                ? '按格：每格一页，纸只走用到的格数（驱动纸张表单必须是 241.3×93.13mm，静默打印要设为默认纸张）'
                : '按张：一页 3 格，最后一张纸剩余格为空白纸'}
            </label>
            <label className="stock-voucher-calibration">
              纸张长度
              <InputNumber
                size="small"
                min={PAPER_LENGTH_MIN_MM}
                max={PAPER_LENGTH_MAX_MM}
                step={0.1}
                precision={1}
                value={paperLengthMm}
                onChange={(value) =>
                  setPaperLengthMm(clampPaperLengthMm(Number(value)))
                }
                style={{ width: 86 }}
              />
              mm（一张纸三等分的高度{printMode === 'cell' ? '；按格模式只用它推导页长' : ''}）
            </label>
            {printMode === 'cell' ? (
              <label className="stock-voucher-calibration">
                页长 {resolveCellHeightMm(paperLengthMm, 0)} mm（= 纸张长度 ÷ 3，
                必须与驱动纸张表单长度一致；表单只能填 93.1 时把纸张长度改成 279.3）
              </label>
            ) : (
              <label className="stock-voucher-calibration">
                格距
                <InputNumber
                  size="small"
                  min={60}
                  max={130}
                  step={0.1}
                  precision={1}
                  value={cellPitchMm}
                  onChange={(value) => {
                    const next = saveCellPitchMm(Number(value))
                    setCellPitchMm(next)
                    setCellPitchCustom(true)
                  }}
                  style={{ width: 86 }}
                />
                mm（实测打印格距与 93.13 不符时用它补偿，例如实测 92 → 填 94.3）
              </label>
            )}
            <label className="stock-voucher-calibration">
              首页补偿
              <InputNumber
                size="small"
                min={-30}
                max={30}
                step={0.5}
                precision={1}
                value={firstSheetOffsetMm}
                onChange={(value) =>
                  setFirstSheetOffsetMm(saveFirstSheetOffsetMm(Number(value)))
                }
                style={{ width: 76 }}
              />
              mm（只作用于第 1 张纸，正数=下移；用于抵消"第一张纸比其他纸高 5mm"，这样就
              不需要额外垫纸）
            </label>
            <label className="stock-voucher-calibration">
              左右边距
              <InputNumber
                size="small"
                min={2}
                max={25}
                step={0.5}
                precision={1}
                value={sidePaddingMm}
                onChange={(value) =>
                  setSidePaddingMm(saveSidePaddingMm(Number(value)))
                }
                style={{ width: 76 }}
              />
              mm（默认 20.5：内容与"备注"列一起收窄，收进打印机可打印区。
              LQ-615KII + 241.3×279.4mm 表单实测右不可打印 19.9mm，故取 20.5；
              换打印机后按自检页两条黑条到纸边的距离重新填）
            </label>
        </div>
      </div>
      <div
        className="stock-voucher-print"
        style={
          { '--voucher-calibration-top': `${printCalibrationMm}mm` } as VoucherStyle
        }
      >
        {printingCalibration
          ? Array.from(
              {
                length:
                  printMode === 'cell'
                    ? CALIBRATION_SHEET_COUNT * VOUCHERS_PER_SHEET
                    : CALIBRATION_SHEET_COUNT,
              },
              (_, sheetIndex) => (
              <div
                className="stock-voucher-sheet stock-voucher-sheet-calib"
                key={`calibration-sheet-${sheetIndex}`}
                  style={
                    sheetIndex === 0 && firstSheetOffsetMm
                      ? printMode === 'cell'
                        ? ({
                            '--voucher-first-offset': `${firstSheetOffsetMm}mm`,
                          } as VoucherStyle)
                        : { marginTop: `${firstSheetOffsetMm}mm` }
                      : undefined
                  }
              >
                {Array.from({ length: perSheet }, (_, slotIndex) => (
                  <VoucherCalibrationPage
                    key={`calibration-${sheetIndex}-${slotIndex}`}
                    index={sheetIndex * perSheet + slotIndex + 1}
                    calibrationMm={printCalibrationMm}
                    cellPitchMm={cellPitchMm}
                    firstSheetOffsetMm={firstSheetOffsetMm}
                    sidePaddingMm={sidePaddingMm}
                    paperLabel={paperLabel}
                  />
                ))}
              </div>
              ),
            )
          : sheets.map((sheet, sheetIndex) => {
          const firstPage = sheet[0]
          return (
            <div
              className="stock-voucher-sheet"
              key={`${firstPage?.orderNo || 'sheet'}-${firstPage?.pageIndex || 0}-${sheetIndex}`}
              style={
                sheetIndex === 0 && firstSheetOffsetMm
                  ? printMode === 'cell'
                    ? ({
                        '--voucher-first-offset': `${firstSheetOffsetMm}mm`,
                      } as VoucherStyle)
                    : { marginTop: `${firstSheetOffsetMm}mm` }
                  : undefined
              }
            >
              {sheet.map((page, slotIndex) =>
                page ? (
                  <OrderVoucherPage
                    key={`${page.orderNo}-${page.pageIndex}`}
                    page={page}
                    template={template}
                    calibrationMm={printCalibrationMm}
                    sidePaddingMm={sidePaddingMm}
                    onEditItemRemark={onEditItemRemark}
                  />
                ) : (
                  <div
                    className="stock-voucher-empty-slot"
                    key={`empty-${sheetIndex}-${slotIndex}`}
                    aria-hidden="true"
                  />
                ),
              )}
            </div>
          )
        })}
      </div>
    </div>,
    document.body,
  )
}
