import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildStoreCountDetailExportRows,
  buildStoreCountListExportRows,
} from '../src/utils/storeCountExport.ts'
import type {
  StoreCountDocumentDetail,
  StoreCountDocumentSummary,
} from '../src/types.ts'

function summary(
  overrides: Partial<StoreCountDocumentSummary> = {},
): StoreCountDocumentSummary {
  return {
    id: 'doc1',
    countNo: 'PD-1',
    storeId: 's1',
    storeName: '师院店',
    date: '2026-12-01',
    scopeType: 'selected',
    includeZero: true,
    onlyBusiness: false,
    status: 'active',
    itemCount: 1,
    totalBookQty: 51,
    totalCountedQty: 2,
    totalBookAmount: 3774,
    totalCountedAmount: 148,
    totalDiff: -49,
    gainQty: 0,
    lossQty: 49,
    gainAmount: 0,
    lossAmount: 3626,
    netAmount: -3626,
    operator: '门店',
    remark: '',
    createdAt: '2026-12-01T10:00:00+08:00',
    updatedAt: '2026-12-01T10:00:00+08:00',
    ...overrides,
  }
}

function detail(): StoreCountDocumentDetail {
  return {
    document: summary(),
    items: [
      {
        id: 'log1',
        lineNo: 1,
        productId: 'p1',
        productName: '烧鹅',
        spec: '',
        unit: '只',
        bookQty: 51,
        countedQty: 2,
        diff: -49,
        price: 74,
        carryAmount: 0,
        orderAmount: 3774,
        bookAmount: 3774,
        countedAmount: 148,
        amount: -3626,
        remark: '',
        operator: '门店',
        source: 'mini_program',
        isLatest: true,
        documentVoided: false,
      },
    ],
  }
}

test('list export keeps current filters and one row per document', () => {
  const rows = buildStoreCountListExportRows([summary()], {
    storeName: '师院店',
    status: 'active',
    rangeText: '2026-12-01 至 2026-12-02',
    keyword: '烧鹅',
    exportedAt: '2026-12-01 12:00:00',
  })
  assert.equal(rows[1][1], '师院店')
  assert.equal(rows[2][1], '已生效')
  assert.equal(rows[8].length, 16)
  assert.equal(rows[9][0], 'PD-1')
  assert.equal(rows[9][3], '指定商品')
})

test('detail export includes summary and product amount columns', () => {
  const rows = buildStoreCountDetailExportRows(
    summary(),
    detail(),
    '2026-12-01 12:00:00',
  )
  assert.equal(rows[1][1], 'PD-1')
  assert.equal(rows[5][1], '指定商品')
  assert.equal(rows[7][1], 1)
  assert.equal(rows[17][0], '序号')
  assert.equal(rows[18][1], '烧鹅')
  assert.equal(rows[18][11], 74)
  assert.equal(rows[18][12], -3626)
})

test('detail export omits products without a difference', () => {
  const source = detail()
  source.items.push({
    ...source.items[0],
    id: 'log2',
    lineNo: 2,
    productId: 'p2',
    productName: '扫把',
    diff: 0,
    amount: 0,
  })

  const rows = buildStoreCountDetailExportRows(
    summary(),
    source,
    '2026-12-01 12:00:00',
  )

  assert.equal(rows[7][1], 1)
  assert.equal(rows[18][1], '烧鹅')
  assert.equal(rows.length, 19)
})
