import type {
  StatsSummary,
  StoreCountDocumentDetail,
  StoreCountDocumentItem,
  StoreCountDocumentSummary,
} from '../types'

export type ExportScope = 'month' | 'early' | 'late'
export type ReconciliationScope = 'early' | 'late'
export type CarryStatus =
  | 'complete'
  | 'no_opening'
  | 'not_in_opening'
  | 'not_in_closing'

export interface ExportPeriod {
  scope: ExportScope
  startDate: string
  endDate: string
  label: string
}

export interface StatsExportRow {
  categoryName: string
  productId: string
  name: string
  spec: string
  unit: string
  qty: number
  price: number | null
  amount: number
}

export interface StatsExportDataset {
  period: ExportPeriod
  rows: StatsExportRow[]
  kindCount: number
  itemCount: number
  summaryAmount: number
  detailAmount: number
  difference: number
}

export interface ReconciliationProductRow {
  productId: string
  categoryName: string
  productName: string
  spec: string
  unit: string
  openingQty: number | null
  openingAmount: number | null
  orderQty: number
  orderAmount: number
  availableQty: number | null
  availableAmount: number | null
  countedQty: number | null
  countedPrice: number | null
  countedAmount: number | null
  consumedQty: number | null
  consumedAmount: number | null
  status: CarryStatus
}

export interface ReconciliationDataset {
  period: ExportPeriod
  rows: ReconciliationProductRow[]
  orderKindCount: number
  orderItemCount: number
  orderAmount: number
  countedItemCount: number
  countedQty: number | null
  countedAmount: number
  previousClosingQty: number | null
  previousClosingAmount: number | null
  availableQty: number | null
  availableAmount: number | null
  consumedQty: number | null
  consumedAmount: number | null
  costAmount: number | null
  statusText: string
  currentDocument: StoreCountDocumentSummary
  previousDocument: StoreCountDocumentSummary | null
}

export function round2(value: number) {
  return Math.round(Number(value || 0) * 100) / 100
}

export function round3(value: number) {
  return Math.round(Number(value || 0) * 1000) / 1000
}

export function resolveExportPeriod(
  monthStart: string,
  monthEnd: string,
  scope: ExportScope,
): ExportPeriod {
  const monthKey = monthStart.slice(0, 7)
  if (scope === 'early') {
    return {
      scope,
      startDate: `${monthKey}-01`,
      endDate: `${monthKey}-15`,
      label: '1–15 号',
    }
  }
  if (scope === 'late') {
    return {
      scope,
      startDate: `${monthKey}-16`,
      endDate: monthEnd,
      label: '16 号–月末',
    }
  }
  return {
    scope: 'month',
    startDate: monthStart,
    endDate: monthEnd,
    label: '整月',
  }
}

export function fileDateKey(startDate: string, endDate: string) {
  return `${startDate.replace(/-/g, '')}-${endDate.replace(/-/g, '')}`
}

function exportSegment(
  item: StatsSummary['groups'][number]['items'][number],
  scope: ExportScope,
) {
  if (scope === 'early') return item.early
  if (scope === 'late') return item.late
  return {
    qty: Number(item.qty || 0),
    amount: Number(item.amount || 0),
    price: Number(item.price || 0),
  }
}

export function buildStatsExportDataset(
  stats: StatsSummary,
  period: ExportPeriod,
): StatsExportDataset {
  const rows: StatsExportRow[] = []
  stats.groups.forEach((group) => {
    group.items.forEach((item) => {
      const segment = exportSegment(item, period.scope)
      const qty = Number(segment.qty || 0)
      if (qty <= 0) return
      rows.push({
        categoryName: group.categoryName || group.categoryKey,
        productId: item.productId,
        name: item.name,
        spec: item.spec,
        unit: item.unit,
        qty,
        price:
          segment.price === null || segment.price === undefined
            ? null
            : Number(segment.price),
        amount: round2(Number(segment.amount || 0)),
      })
    })
  })

  const detailAmount = round2(rows.reduce((sum, row) => sum + row.amount, 0))
  const itemCount = round3(rows.reduce((sum, row) => sum + row.qty, 0))
  const summaryAmount =
    period.scope === 'month'
      ? round2(Number(stats.totalAmount || 0))
      : detailAmount

  return {
    period,
    rows,
    kindCount: rows.length,
    itemCount,
    summaryAmount,
    detailAmount,
    difference: round2(summaryAmount - detailAmount),
  }
}

function documentTime(document: StoreCountDocumentSummary) {
  const created = new Date(document.createdAt || 0).getTime()
  return Number.isFinite(created) ? created : 0
}

export function sortCountDocumentsNewest(
  documents: StoreCountDocumentSummary[],
) {
  return documents.slice().sort((a, b) => {
    const dateCompare = String(b.date || '').localeCompare(String(a.date || ''))
    if (dateCompare) return dateCompare
    return documentTime(b) - documentTime(a)
  })
}

export function latestActiveCountDocument(
  documents: StoreCountDocumentSummary[],
) {
  return (
    sortCountDocumentsNewest(
      documents.filter((document) => document.status === 'active'),
    )[0] || null
  )
}

function countedAmountOf(item: StoreCountDocumentItem) {
  return round2(Number(item.countedQty || 0) * Number(item.price || 0))
}

function countedAmountsOf(items: StoreCountDocumentItem[]) {
  return round2(items.reduce((sum, item) => sum + countedAmountOf(item), 0))
}

function itemQtyOf(items: StoreCountDocumentItem[]) {
  return round3(
    items.reduce((sum, item) => sum + Number(item.countedQty || 0), 0),
  )
}

function statusTextOf(rows: ReconciliationProductRow[], hasOpening: boolean) {
  if (!hasOpening) return '无期初结存'
  if (!rows.length) return '无盘点明细'
  if (rows.some((row) => row.status === 'not_in_opening')) {
    return '部分商品未盘上期'
  }
  if (rows.some((row) => row.status === 'not_in_closing')) {
    return '部分商品未盘本期'
  }
  return '数据完整'
}

export function buildReconciliationDataset(
  stats: StatsSummary,
  period: ExportPeriod,
  currentDetail: StoreCountDocumentDetail,
  previousDetail: StoreCountDocumentDetail | null,
): ReconciliationDataset {
  if (period.scope === 'month') {
    throw new Error('盘点对账只支持上半月或下半月')
  }

  const orderMap = new Map<
    string,
    {
      categoryName: string
      productName: string
      spec: string
      unit: string
      qty: number
      amount: number
    }
  >()
  stats.groups.forEach((group) => {
    group.items.forEach((item) => {
      const segment = period.scope === 'early' ? item.early : item.late
      const qty = Number(segment.qty || 0)
      if (qty <= 0) return
      orderMap.set(item.productId, {
        categoryName: group.categoryName || group.categoryKey,
        productName: item.name,
        spec: item.spec,
        unit: item.unit,
        qty,
        amount: round2(Number(segment.amount || 0)),
      })
    })
  })

  const previousMap = new Map(
    (previousDetail?.items || []).map((item) => [
      String(item.productId || ''),
      item,
    ]),
  )
  const currentMap = new Map(
    currentDetail.items.map((item) => [
      String(item.productId || ''),
      item,
    ]),
  )
  const productIds = new Set([
    ...Array.from(orderMap.keys()).filter(Boolean),
    ...Array.from(previousMap.keys()).filter(Boolean),
    ...Array.from(currentMap.keys()).filter(Boolean),
  ])
  const rows = Array.from(productIds)
    .map((productId): ReconciliationProductRow => {
      const order = orderMap.get(productId)
      const previousItem = previousMap.get(productId)
      const currentItem = currentMap.get(productId)
      const previousIsFullScope =
        previousDetail?.document.scopeType === 'all'
      const currentIsFullScope = currentDetail.document.scopeType === 'all'

      const openingQty = previousDetail
        ? previousItem
          ? round3(Number(previousItem.countedQty || 0))
          : previousIsFullScope
            ? 0
            : null
        : null
      const openingAmount = previousDetail
        ? previousItem
          ? countedAmountOf(previousItem)
          : previousIsFullScope
            ? 0
            : null
        : null
      const countedQty = currentItem
        ? round3(Number(currentItem.countedQty || 0))
        : currentIsFullScope
          ? 0
          : null
      const countedAmount = currentItem
        ? countedAmountOf(currentItem)
        : currentIsFullScope
          ? 0
          : null
      const orderQty = round3(Number(order?.qty || 0))
      const orderAmount = round2(Number(order?.amount || 0))
      const availableQty =
        openingQty === null ? null : round3(openingQty + orderQty)
      const availableAmount =
        openingAmount === null ? null : round2(openingAmount + orderAmount)
      const consumedQty =
        availableQty === null || countedQty === null
          ? null
          : round3(availableQty - countedQty)
      const consumedAmount =
        availableAmount === null || countedAmount === null
          ? null
          : round2(availableAmount - countedAmount)
      const status: CarryStatus = !previousDetail
        ? 'no_opening'
        : openingQty === null
          ? 'not_in_opening'
          : countedQty === null
            ? 'not_in_closing'
            : 'complete'

      return {
        productId,
        categoryName: order?.categoryName || '盘点商品',
        productName:
          order?.productName ||
          currentItem?.productName ||
          previousItem?.productName ||
          '未知商品',
        spec: order?.spec || currentItem?.spec || previousItem?.spec || '',
        unit: order?.unit || currentItem?.unit || previousItem?.unit || '件',
        openingQty,
        openingAmount,
        orderQty,
        orderAmount,
        availableQty,
        availableAmount,
        countedQty,
        countedPrice: currentItem ? Number(currentItem.price || 0) : null,
        countedAmount,
        consumedQty,
        consumedAmount,
        status,
      }
    })
    .sort(
      (a, b) =>
        a.categoryName.localeCompare(b.categoryName, 'zh-CN') ||
        a.productName.localeCompare(b.productName, 'zh-CN'),
    )

  const orderAmount = round2(rows.reduce((sum, row) => sum + row.orderAmount, 0))
  const countedAmount = round2(
    rows.reduce((sum, row) => sum + Number(row.countedAmount || 0), 0),
  )
  const countedQty =
    rows.length > 0 && rows.every((row) => row.countedQty !== null)
      ? round3(
          rows.reduce((sum, row) => sum + Number(row.countedQty || 0), 0),
        )
      : null
  const orderItemCount = round3(
    rows.reduce((sum, row) => sum + row.orderQty, 0),
  )
  const previousClosingAmount = previousDetail
    ? countedAmountsOf(previousDetail.items)
    : null
  const previousClosingQty = previousDetail
    ? itemQtyOf(previousDetail.items)
    : null
  const availableAmount =
    previousClosingAmount === null
      ? null
      : round2(previousClosingAmount + orderAmount)
  const availableQty =
    previousClosingQty === null
      ? null
      : round3(previousClosingQty + orderItemCount)
  const hasCompleteRows =
    rows.length > 0 &&
    rows.every(
      (row) => row.consumedAmount !== null && row.consumedQty !== null,
    )
  const costAmount = hasCompleteRows
    ? round2(rows.reduce((sum, row) => sum + Number(row.consumedAmount || 0), 0))
    : null
  const consumedQty = hasCompleteRows
    ? round3(rows.reduce((sum, row) => sum + Number(row.consumedQty || 0), 0))
    : null

  return {
    period,
    rows,
    orderKindCount: orderMap.size,
    orderItemCount,
    orderAmount,
    countedItemCount: currentDetail.items.length,
    countedQty,
    countedAmount,
    previousClosingQty,
    previousClosingAmount,
    availableQty,
    availableAmount,
    consumedQty,
    consumedAmount: costAmount,
    costAmount,
    statusText: statusTextOf(rows, !!previousDetail),
    currentDocument: currentDetail.document,
    previousDocument: previousDetail?.document || null,
  }
}
