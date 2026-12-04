import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildReconciliationDataset,
  buildStatsExportDataset,
  latestActiveCountDocument,
  resolveExportPeriod,
  sortCountDocumentsNewest,
} from '../src/utils/halfMonthReconciliation.ts'
import type {
  StatsSummary,
  StoreCountDocumentDetail,
  StoreCountDocumentSummary,
} from '../src/types.ts'

const stats: StatsSummary = {
  kindCount: 2,
  itemCount: 12,
  totalAmount: 96,
  groups: [
    {
      categoryKey: 'meat',
      categoryName: '荤菜',
      items: [
        {
          productId: 'p1',
          name: '烧鹅',
          spec: '',
          unit: '只',
          qty: 10,
          amount: 80,
          price: 8,
          early: { qty: 4, amount: 30, price: 7.5 },
          late: { qty: 6, amount: 50, price: 8.3333 },
        },
      ],
    },
    {
      categoryKey: 'mat',
      categoryName: '物料',
      items: [
        {
          productId: 'p2',
          name: '打包盒',
          spec: '',
          unit: '个',
          qty: 2,
          amount: 16,
          price: 8,
          early: { qty: 2, amount: 16, price: 8 },
          late: { qty: 0, amount: 0, price: null },
        },
      ],
    },
  ],
}

function countDocument(
  id: string,
  date: string,
  status: 'active' | 'voided' = 'active',
  scopeType: 'all' | 'selected' = 'all',
): StoreCountDocumentSummary {
  return {
    id,
    countNo: id,
    storeId: 's1',
    storeName: '师院店',
    date,
    scopeType,
    includeZero: true,
    onlyBusiness: false,
    status,
    itemCount: 1,
    totalBookQty: 0,
    totalCountedQty: 0,
    totalDiff: 0,
    gainQty: 0,
    lossQty: 0,
    gainAmount: 0,
    lossAmount: 0,
    netAmount: 0,
    operator: '测试',
    remark: '',
    createdAt: `${date} 10:00:00`,
    updatedAt: `${date} 10:00:00`,
  }
}

function countDetail(
  document: StoreCountDocumentSummary,
  countedQty: number,
  price: number,
  productId = 'p1',
): StoreCountDocumentDetail {
  return {
    document,
    items: [
      {
        id: `${document.id}-line`,
        lineNo: 1,
        productId,
        productName: productId === 'p1' ? '烧鹅' : `商品${productId}`,
        spec: '',
        unit: '只',
        bookQty: 0,
        countedQty,
        diff: 0,
        price,
        amount: 0,
        remark: '',
        operator: '测试',
        source: '',
        isLatest: true,
        documentVoided: false,
      },
    ],
  }
}

test('resolveExportPeriod returns exact half-month ranges', () => {
  assert.deepEqual(
    resolveExportPeriod('2026-11-01', '2026-11-30', 'early'),
    {
      scope: 'early',
      startDate: '2026-11-01',
      endDate: '2026-11-15',
      label: '1–15 号',
    },
  )
  assert.deepEqual(
    resolveExportPeriod('2026-11-01', '2026-11-30', 'late'),
    {
      scope: 'late',
      startDate: '2026-11-16',
      endDate: '2026-11-30',
      label: '16 号–月末',
    },
  )
})

test('buildStatsExportDataset uses the selected segment only', () => {
  const early = buildStatsExportDataset(
    stats,
    resolveExportPeriod('2026-11-01', '2026-11-30', 'early'),
  )
  assert.equal(early.kindCount, 2)
  assert.equal(early.itemCount, 6)
  assert.equal(early.summaryAmount, 46)
  assert.equal(early.detailAmount, 46)
  assert.equal(early.difference, 0)

  const late = buildStatsExportDataset(
    stats,
    resolveExportPeriod('2026-11-01', '2026-11-30', 'late'),
  )
  assert.equal(late.kindCount, 1)
  assert.equal(late.itemCount, 6)
  assert.equal(late.summaryAmount, 50)
})

test('buildStatsExportDataset exposes a month summary mismatch', () => {
  const result = buildStatsExportDataset(
    { ...stats, totalAmount: 100 },
    resolveExportPeriod('2026-11-01', '2026-11-30', 'month'),
  )
  assert.equal(result.summaryAmount, 100)
  assert.equal(result.detailAmount, 96)
  assert.equal(result.difference, 4)
})

test('latest count document ignores voided rows and sorts by date then createdAt', () => {
  const documents = [
    countDocument('old', '2026-11-15'),
    countDocument('voided', '2026-11-16', 'voided'),
    countDocument('new-a', '2026-11-16'),
    countDocument('new-b', '2026-11-16'),
  ]
  const sorted = sortCountDocumentsNewest(documents)
  assert.deepEqual(
    sorted.map((document) => document.id),
    ['voided', 'new-a', 'new-b', 'old'],
  )
  assert.equal(latestActiveCountDocument(documents)?.id, 'new-a')
})

test('buildReconciliationDataset calculates cost and product differences', () => {
  const current = countDocument('current', '2026-11-15')
  const previous = countDocument('previous', '2026-10-31')
  const result = buildReconciliationDataset(
    stats,
    resolveExportPeriod('2026-11-01', '2026-11-30', 'early'),
    countDetail(current, 3, 8),
    countDetail(previous, 2, 8),
  )

  assert.equal(result.orderAmount, 46)
  assert.equal(result.countedAmount, 24)
  assert.equal(result.previousClosingAmount, 16)
  assert.equal(result.costAmount, 38)
  assert.equal(result.rows[0].openingQty, 2)
  assert.equal(result.rows[0].availableQty, 6)
  assert.equal(result.rows[0].consumedQty, 3)
  assert.equal(result.rows[0].consumedAmount, 22)
  assert.equal(result.rows[0].status, 'complete')
  assert.equal(result.statusText, '数据完整')
})

test('buildReconciliationDataset does not turn missing opening stock into zero', () => {
  const current = countDocument('current', '2026-11-15')
  const result = buildReconciliationDataset(
    stats,
    resolveExportPeriod('2026-11-01', '2026-11-30', 'early'),
    countDetail(current, 3, 8),
    null,
  )

  assert.equal(result.previousClosingAmount, null)
  assert.equal(result.previousClosingQty, null)
  assert.equal(result.availableAmount, null)
  assert.equal(result.consumedQty, null)
  assert.equal(result.costAmount, null)
  assert.equal(result.statusText, '无期初结存')
})

const carryStats: StatsSummary = {
  kindCount: 1,
  itemCount: 5,
  totalAmount: 50000,
  groups: [
    {
      categoryKey: 'meat',
      categoryName: '荤菜',
      items: [
        {
          productId: 'p1',
          name: '烧鹅',
          spec: '',
          unit: '斤',
          qty: 5,
          amount: 50000,
          price: 10000,
          early: { qty: 0, amount: 0, price: null },
          late: { qty: 5, amount: 50000, price: 10000 },
        },
      ],
    },
  ],
}

test('carries three万元 opening plus five万元 incoming into next half', () => {
  const previous = countDocument('previous', '2026-11-15')
  const current = countDocument('current', '2026-11-30')
  const result = buildReconciliationDataset(
    carryStats,
    resolveExportPeriod('2026-11-01', '2026-11-30', 'late'),
    countDetail(current, 0, 10000),
    countDetail(previous, 3, 10000),
  )

  assert.equal(result.previousClosingAmount, 30000)
  assert.equal(result.orderAmount, 50000)
  assert.equal(result.availableAmount, 80000)
  assert.equal(result.countedAmount, 0)
  assert.equal(result.consumedAmount, 80000)
  assert.equal(result.rows[0].consumedQty, 8)
})

test('uses period-end inventory when calculating rolling consumption', () => {
  const previous = countDocument('previous', '2026-11-15')
  const current = countDocument('current', '2026-11-30')
  const result = buildReconciliationDataset(
    carryStats,
    resolveExportPeriod('2026-11-01', '2026-11-30', 'late'),
    countDetail(current, 1, 10000),
    countDetail(previous, 3, 10000),
  )

  assert.equal(result.consumedAmount, 70000)
  assert.equal(result.rows[0].consumedQty, 7)
})

test('full-scope count treats an omitted product as zero', () => {
  const previous = countDocument('previous', '2026-11-15', 'active', 'all')
  const current = countDocument('current', '2026-11-30', 'active', 'all')
  const result = buildReconciliationDataset(
    carryStats,
    resolveExportPeriod('2026-11-01', '2026-11-30', 'late'),
    countDetail(current, 2, 10000, 'p2'),
    countDetail(previous, 3, 10000),
  )

  assert.equal(result.rows[0].countedQty, 0)
  assert.equal(result.rows[0].consumedQty, 8)
  assert.equal(result.rows[0].status, 'complete')
  assert.equal(result.countedQty, 2)
})

test('selected-scope count marks an omitted product as not counted', () => {
  const previous = countDocument('previous', '2026-11-15', 'active', 'all')
  const current = countDocument(
    'current',
    '2026-11-30',
    'active',
    'selected',
  )
  const result = buildReconciliationDataset(
    carryStats,
    resolveExportPeriod('2026-11-01', '2026-11-30', 'late'),
    countDetail(current, 2, 10000, 'p2'),
    countDetail(previous, 3, 10000),
  )

  assert.equal(result.rows[0].countedQty, null)
  assert.equal(result.rows[0].consumedQty, null)
  assert.equal(result.rows[0].status, 'not_in_closing')
  assert.equal(result.countedQty, null)
  assert.equal(result.costAmount, null)
  assert.equal(result.statusText, '部分商品未盘本期')
})

test('selected opening count marks an omitted product as unknown', () => {
  const previous = countDocument(
    'previous',
    '2026-11-15',
    'active',
    'selected',
  )
  const current = countDocument('current', '2026-11-30')
  const result = buildReconciliationDataset(
    carryStats,
    resolveExportPeriod('2026-11-01', '2026-11-30', 'late'),
    countDetail(current, 0, 10000),
    countDetail(previous, 2, 10000, 'p2'),
  )

  const product = result.rows.find((row) => row.productId === 'p1')
  assert.ok(product)
  assert.equal(product.openingQty, null)
  assert.equal(product.consumedQty, null)
  assert.equal(product.status, 'not_in_opening')
  assert.equal(result.costAmount, null)
  assert.equal(result.statusText, '部分商品未盘上期')
})
