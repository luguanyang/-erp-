import dayjs from 'dayjs'
import type {
  StoreCountDocumentDetail,
  StoreCountDocumentSummary,
} from '../types'

export type StoreCountExportCell = string | number | null

export interface StoreCountListExportOptions {
  storeName: string
  status: string
  rangeText: string
  keyword: string
  exportedAt: string
}

function scopeLabel(scopeType: string) {
  return scopeType === 'selected' ? '指定商品' : '全场'
}

function statusLabel(status: string) {
  if (status === 'active') return '已生效'
  if (status === 'voided') return '已作废'
  return '全部状态'
}

export function buildStoreCountListExportRows(
  rows: StoreCountDocumentSummary[],
  options: StoreCountListExportOptions,
): StoreCountExportCell[][] {
  const aoa: StoreCountExportCell[][] = [
    ['门店盘点单列表导出'],
    ['门店', options.storeName],
    ['状态', statusLabel(options.status)],
    ['日期区间', options.rangeText],
    ['关键字', options.keyword || '无'],
    ['单据数量', rows.length],
    ['导出时间', options.exportedAt],
    [],
    [
      '盘点单号',
      '盘点日期',
      '门店',
      '范围',
      '商品数',
      '账面总量',
      '实盘总量',
      '账面金额',
      '实盘金额',
      '差异',
      '盘盈金额',
      '盘亏金额',
      '净差异',
      '状态',
      '操作人',
      '创建时间',
    ],
  ]
  rows.forEach((row) => {
    aoa.push([
      row.countNo,
      row.date,
      row.storeName,
      scopeLabel(row.scopeType),
      Number(row.itemCount || 0),
      Number(row.totalBookQty || 0),
      Number(row.totalCountedQty || 0),
      Number(row.totalBookAmount || 0),
      Number(row.totalCountedAmount || 0),
      Number(row.totalDiff || 0),
      Number(row.gainAmount || 0),
      Number(row.lossAmount || 0),
      Number(row.netAmount || 0),
      row.status === 'voided' ? '已作废' : '已生效',
      row.operator || '',
      row.createdAt
        ? dayjs(String(row.createdAt)).format('YYYY-MM-DD HH:mm')
        : '',
    ])
  })
  return aoa
}

export function buildStoreCountDetailExportRows(
  record: StoreCountDocumentSummary,
  detail: StoreCountDocumentDetail,
  exportedAt: string,
): StoreCountExportCell[][] {
  const document = detail.document || record
  const date = document.date || record.date || ''
  const periodStart = document.periodStart || date
  const periodEnd = document.periodEnd || date
  const items = detail.items || []
  const diffItems = items.filter((item) => Number(item.diff || 0) !== 0)
  const rows: StoreCountExportCell[][] = [
    ['门店盘点单明细导出'],
    ['盘点单号', document.countNo || record.countNo || ''],
    ['门店', document.storeName || record.storeName || ''],
    ['盘点日期', date],
    [
      '盘点区间',
      periodStart === periodEnd ? periodStart : `${periodStart} 至 ${periodEnd}`,
    ],
    ['范围', scopeLabel(document.scopeType || record.scopeType)],
    ['商品数', Number(document.itemCount || detail.items.length || 0)],
    ['有差异商品数', diffItems.length],
    ['账面金额合计', Number(document.totalBookAmount || 0)],
    ['实盘金额合计', Number(document.totalCountedAmount || 0)],
    ['操作人', document.operator || record.operator || ''],
    ['导出时间', exportedAt],
    ['差异数量合计', Number(document.totalDiff || 0)],
    ['盘盈金额', Number(document.gainAmount || 0)],
    ['盘亏金额', Number(document.lossAmount || 0)],
    ['净差异', Number(document.netAmount || 0)],
    [],
    [
      '序号',
      '商品',
      '规格',
      '单位',
      '上期结转金额',
      '本期领货金额',
      '账面数',
      '账面金额',
      '实盘数',
      '实盘金额',
      '差异',
      '单价',
      '差异金额',
      '操作人',
      '备注',
    ],
  ]
  if (!items.length) {
    rows.push(['本次盘点无商品明细'])
    return rows
  }
  if (!diffItems.length) {
    rows.push(['本次盘点无差异'])
    return rows
  }
  diffItems.forEach((item) => {
    rows.push([
      item.lineNo || '',
      item.productName,
      item.spec || '',
      item.unit || '',
      Number(item.carryAmount || 0),
      Number(item.orderAmount || 0),
      Number(item.bookQty || 0),
      Number(
        item.bookAmount !== undefined
          ? item.bookAmount
          : Number(item.bookQty || 0) * Number(item.price || 0),
      ),
      Number(item.countedQty || 0),
      Number(
        item.countedAmount !== undefined
          ? item.countedAmount
          : Number(item.countedQty || 0) * Number(item.price || 0),
      ),
      Number(item.diff || 0),
      Number(item.price || 0),
      Number(item.amount || 0),
      item.operator || '',
      item.remark || '',
    ])
  })
  return rows
}
