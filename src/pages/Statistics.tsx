import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Descriptions,
  Modal,
  Row,
  Select,
  Space,
  Statistic,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd'
import { DownloadOutlined, SearchOutlined } from '@ant-design/icons'
import dayjs, { type Dayjs } from 'dayjs'
import { api } from '../api'
import PageHeader from '../components/PageHeader'
import type {
  StatsSummary,
  StoreCountDocumentSummary,
  StoreDetailData,
  StoreItem,
} from '../types'
import {
  buildReconciliationDataset,
  buildStatsExportDataset,
  fileDateKey,
  latestActiveCountDocument,
  resolveExportPeriod,
  sortCountDocumentsNewest,
  type CarryStatus,
  type ExportScope,
  type ReconciliationDataset,
} from '../utils/halfMonthReconciliation'

const exportScopeOptions: Array<{ value: ExportScope; label: string }> = [
  { value: 'month', label: '整月' },
  { value: 'early', label: '1–15 号' },
  { value: 'late', label: '16 号–月末' },
]

function carryStatusMeta(status: CarryStatus) {
  if (status === 'not_in_opening') {
    return { color: 'red', label: '上期未盘该商品' }
  }
  if (status === 'not_in_closing') {
    return { color: 'red', label: '本期未盘该商品' }
  }
  if (status === 'no_opening') {
    return { color: 'orange', label: '无期初盘点' }
  }
  return { color: 'green', label: '正常结转' }
}

async function loadAllCountDocuments(params: {
  storeId: string
  status: 'active'
  startDate?: string
  endDate?: string
}) {
  const all: StoreCountDocumentSummary[] = []
  for (let page = 1; page <= 30; page += 1) {
    const res = await api.storeCountDocumentList({
      ...params,
      page,
      pageSize: 200,
    })
    all.push(...res.list)
    if (all.length >= res.total || res.list.length < res.pageSize) break
  }
  return sortCountDocumentsNewest(all)
}

/** 分段单元格：第一行单价，第二行「件数 单位 · 金额」；该段没有销售显示破折号。 */
function renderSegment(
  segment: { qty: number; amount: number; price: number | null } | undefined,
  unit: string,
) {
  if (!segment || Number(segment.qty || 0) <= 0) {
    return <span style={{ color: '#9ca3af' }}>—</span>
  }
  return (
    <div style={{ lineHeight: 1.35 }}>
      <div style={{ fontWeight: 600 }}>¥{Number(segment.price || 0).toFixed(2)}</div>
      <div style={{ color: '#9ca3af', fontSize: 12 }}>
        {segment.qty} {unit} · ¥{Number(segment.amount || 0).toFixed(2)}
      </div>
    </div>
  )
}

export default function Statistics() {
  const [stores, setStores] = useState<StoreItem[]>([])
  const [stats, setStats] = useState<StatsSummary | null>(null)
  const [storeId, setStoreId] = useState('')
  // 按月份统计：默认当前月，分成 1–15 号与 16 号–月末两段。
  const [month, setMonth] = useState<Dayjs>(dayjs())
  const [exportScope, setExportScope] = useState<ExportScope>('month')
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [storeDetail, setStoreDetail] = useState<StoreDetailData | null>(null)
  const [reconcileOpen, setReconcileOpen] = useState(false)
  const [reconcilePreparing, setReconcilePreparing] = useState(false)
  const [reconcileExporting, setReconcileExporting] = useState(false)
  const [reconcileDocs, setReconcileDocs] = useState<StoreCountDocumentSummary[]>([])
  const [selectedCountNo, setSelectedCountNo] = useState('')
  const [previousCountDoc, setPreviousCountDoc] =
    useState<StoreCountDocumentSummary | null>(null)
  const [reconcilePreview, setReconcilePreview] =
    useState<ReconciliationDataset | null>(null)
  const [reconcilePreviewLoading, setReconcilePreviewLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.statsProductSummary({
        storeId,
        startDate: month.startOf('month').format('YYYY-MM-DD'),
        endDate: month.endOf('month').format('YYYY-MM-DD'),
      })
      setStats(res)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载统计失败')
    } finally {
      setLoading(false)
    }
  }, [storeId, month])

  useEffect(() => {
    api
      .storeList()
      .then((res) => setStores(res.list))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    setReconcileOpen(false)
    setReconcileDocs([])
    setSelectedCountNo('')
    setPreviousCountDoc(null)
    setReconcilePreview(null)
  }, [storeId, month, exportScope])

  useEffect(() => {
    if (!reconcileOpen || !stats || !selectedCountNo || exportScope === 'month') {
      setReconcilePreview(null)
      return
    }
    let cancelled = false
    setReconcilePreviewLoading(true)
    setReconcilePreview(null)
    Promise.all([
      api.storeCountDocumentDetail(selectedCountNo),
      previousCountDoc
        ? api.storeCountDocumentDetail(previousCountDoc.countNo)
        : Promise.resolve(null),
    ])
      .then(([currentDetail, previousDetail]) => {
        if (cancelled) return
        setReconcilePreview(
          buildReconciliationDataset(
            stats,
            periodFor(),
            currentDetail,
            previousDetail,
          ),
        )
      })
      .catch((err) => {
        if (!cancelled) {
          message.error(err instanceof Error ? err.message : '加载对账明细失败')
        }
      })
      .finally(() => {
        if (!cancelled) setReconcilePreviewLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    exportScope,
    month,
    previousCountDoc,
    reconcileOpen,
    selectedCountNo,
    stats,
  ])

  async function openStoreDetail(productId: string) {
    try {
      const res = await api.statsProductStoreDetail({
        productId,
        startDate: month.startOf('month').format('YYYY-MM-DD'),
        endDate: month.endOf('month').format('YYYY-MM-DD'),
      })
      setStoreDetail(res)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载门店明细失败')
    }
  }

  function periodFor(scope: ExportScope = exportScope) {
    return resolveExportPeriod(
      month.startOf('month').format('YYYY-MM-DD'),
      month.endOf('month').format('YYYY-MM-DD'),
      scope,
    )
  }

  async function exportExcel() {
    if (!stats || !stats.groups.length) {
      message.warning('暂无可导出的统计数据')
      return
    }
    const period = periodFor()
    const dataset = buildStatsExportDataset(stats, period)
    if (!dataset.rows.length) {
      message.warning('当前统计范围内没有可导出的商品')
      return
    }
    if (Math.abs(dataset.difference) > 0.01) {
      message.error(
        `统计汇总与明细合计不一致，差额 ¥${dataset.difference.toFixed(2)}，请重新查询后再导出`,
      )
      return
    }

    setExporting(true)
    try {
      const XLSX = await import('xlsx')
      const storeName = storeId
        ? stores.find((s) => s.id === storeId)?.name || ''
        : '全部门店'
      const rows: Array<Array<string | number>> = [
        ['下单统计导出'],
        ['统计门店', storeName],
        ['统计日期', `${period.startDate} 至 ${period.endDate}`],
        ['统计口径', period.label],
        ['商品种类', dataset.kindCount],
        ['汇总金额', dataset.summaryAmount],
        ['明细合计', dataset.detailAmount],
        ['校验差额'],
        [],
      ]

      if (period.scope === 'month') {
        rows.push([
          '分类',
          '商品',
          '规格',
          '累计份数',
          '单位',
          '单价',
          '1–15 单价',
          '1–15 件数',
          '1–15 金额',
          '16–月末 单价',
          '16–月末 件数',
          '16–月末 金额',
          '合计金额',
        ])
        stats.groups.forEach((group) => {
          group.items.forEach((item) => {
            if (Number(item.qty || 0) <= 0) return
            rows.push([
              group.categoryName || group.categoryKey,
              item.name,
              item.spec,
              Number(item.qty || 0),
              item.unit,
              Number(item.price || 0),
              item.early?.price === null ? '' : Number(item.early?.price || 0),
              Number(item.early?.qty || 0),
              Number(item.early?.amount || 0),
              item.late?.price === null ? '' : Number(item.late?.price || 0),
              Number(item.late?.qty || 0),
              Number(item.late?.amount || 0),
              Number(item.amount || 0),
            ])
          })
        })
      } else {
        rows.push([
          '分类',
          '商品',
          '规格',
          `${period.label}件数`,
          '单位',
          `${period.label}单价`,
          `${period.label}金额`,
        ])
        dataset.rows.forEach((item) => {
          rows.push([
            item.categoryName,
            item.name,
            item.spec,
            item.qty,
            item.unit,
            item.price === null ? '' : item.price,
            item.amount,
          ])
        })
      }

      const sheet = XLSX.utils.aoa_to_sheet(rows)
      const amountColumn = period.scope === 'month' ? 'M' : 'G'
      const endRow = 10 + dataset.rows.length
      sheet.B6 = { t: 'n', v: dataset.summaryAmount, z: '0.00' }
      sheet.B7 = { t: 'n', v: dataset.detailAmount, z: '0.00' }
      sheet.B8 = {
        t: 'n',
        f: `ROUND(SUM(${amountColumn}11:${amountColumn}${endRow})-B6,2)`,
        z: '0.00',
      }
      sheet['!cols'] =
        period.scope === 'month'
          ? [
              { wch: 12 },
              { wch: 24 },
              { wch: 16 },
              { wch: 12 },
              { wch: 8 },
              { wch: 12 },
              { wch: 12 },
              { wch: 12 },
              { wch: 14 },
              { wch: 14 },
              { wch: 14 },
              { wch: 16 },
              { wch: 14 },
            ]
          : [
              { wch: 12 },
              { wch: 24 },
              { wch: 16 },
              { wch: 14 },
              { wch: 8 },
              { wch: 14 },
              { wch: 14 },
            ]
      sheet['!autofilter'] = {
        ref: `A10:${amountColumn}${endRow}`,
      }
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, sheet, '下单统计')
      XLSX.writeFile(
        workbook,
        `下单统计_${storeName}_${fileDateKey(period.startDate, period.endDate)}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`,
      )
      message.success(`已导出${period.label}下单统计`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出统计失败')
    } finally {
      setExporting(false)
    }
  }

  async function openReconciliation() {
    if (loading) {
      message.warning('统计数据仍在加载，请稍后再生成盘点对账')
      return
    }
    if (!storeId) {
      message.warning('盘点对账一次只处理一个门店，请先选择门店')
      return
    }
    if (exportScope === 'month') {
      message.warning('盘点对账请选择 1–15 号或 16 号–月末')
      return
    }
    if (!stats || !stats.groups.length) {
      message.warning('当前月份暂无下单统计数据')
      return
    }

    const period = periodFor()
    setReconcilePreparing(true)
    try {
      const currentDocs = await loadAllCountDocuments({
        storeId,
        status: 'active',
        startDate: period.startDate,
        endDate: period.endDate,
      })
      if (!currentDocs.length) {
        message.warning('该区间没有已生效盘点单')
        return
      }

      const previousEndDate = dayjs(period.startDate)
        .subtract(1, 'day')
        .format('YYYY-MM-DD')
      const previousDocs = await loadAllCountDocuments({
        storeId,
        status: 'active',
        endDate: previousEndDate,
      })

      setReconcileDocs(currentDocs)
      setSelectedCountNo(currentDocs[0].countNo)
      setPreviousCountDoc(latestActiveCountDocument(previousDocs))
      setReconcilePreview(null)
      setReconcileOpen(true)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载盘点单失败')
    } finally {
      setReconcilePreparing(false)
    }
  }

  async function exportReconciliation() {
    if (!reconcilePreview) {
      message.warning('对账明细仍在加载，请稍后再导出')
      return
    }
    const period = periodFor()
    setReconcileExporting(true)
    try {
      const dataset = reconcilePreview
      const XLSX = await import('xlsx')
      const storeName = stores.find((store) => store.id === storeId)?.name || ''

      const summaryRows: Array<Array<string | number>> = [
        ['半月盘点对账表'],
        ['门店', storeName],
        ['统计范围', `${period.startDate} 至 ${period.endDate}`],
        ['统计口径', period.label],
        ['导出时间', dayjs().format('YYYY-MM-DD HH:mm:ss')],
        [],
        ['期初盘点单号', dataset.previousDocument?.countNo || '无'],
        ['期初盘点日期', dataset.previousDocument?.date || '无'],
        ['期初结存数量', dataset.previousClosingQty ?? '无期初结存'],
        ['期初结存金额', dataset.previousClosingAmount ?? '无期初结存'],
        ['本期领货件数', dataset.orderItemCount],
        ['本期领货金额', dataset.orderAmount],
        ['本期可用数量', dataset.availableQty ?? '无期初结存'],
        ['本期可用金额', dataset.availableAmount ?? '无期初结存'],
        ['期末盘点单号', dataset.currentDocument.countNo],
        ['期末盘点日期', dataset.currentDocument.date],
        ['期末盘点商品数', dataset.countedItemCount],
        ['期末盘点数量', dataset.countedQty ?? '数据不完整'],
        ['期末盘点金额', dataset.countedAmount],
        ['本期消耗数量', dataset.consumedQty ?? '数据不完整'],
        ['本期消耗金额', dataset.consumedAmount ?? '数据不完整'],
        ['数据状态', dataset.statusText],
      ]
      const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows)
      summarySheet['!cols'] = [{ wch: 20 }, { wch: 28 }]

      const detailRows: Array<Array<string | number>> = [
        [
          '分类',
          '商品',
          '规格',
          '单位',
          '期初实盘数',
          '期初结存金额',
          `${period.label}下单数`,
          `${period.label}下单金额`,
          '本期可用数',
          '本期可用金额',
          '期末实盘数',
          '期末实盘金额',
          '本期消耗数',
          '本期消耗金额',
          '盘点单价',
          '结转状态',
        ],
      ]
      dataset.rows.forEach((row) => {
        const status = carryStatusMeta(row.status)
        detailRows.push([
          row.categoryName,
          row.productName,
          row.spec,
          row.unit,
          row.openingQty ?? '未盘',
          row.openingAmount ?? '未盘',
          row.orderQty,
          row.orderAmount,
          row.availableQty ?? '未盘',
          row.availableAmount ?? '未盘',
          row.countedQty ?? '未盘',
          row.countedAmount ?? '未盘',
          row.consumedQty ?? '数据不完整',
          row.consumedAmount ?? '数据不完整',
          row.countedPrice ?? '未盘',
          status.label,
        ])
      })
      const detailSheet = XLSX.utils.aoa_to_sheet(detailRows)
      detailSheet['!cols'] = [
        { wch: 12 },
        { wch: 24 },
        { wch: 16 },
        { wch: 8 },
        { wch: 16 },
        { wch: 16 },
        { wch: 14 },
        { wch: 16 },
        { wch: 14 },
        { wch: 16 },
        { wch: 14 },
        { wch: 16 },
        { wch: 14 },
        { wch: 16 },
        { wch: 12 },
        { wch: 16 },
        { wch: 20 },
      ]
      detailSheet['!autofilter'] = {
        ref: `A1:Q${detailRows.length}`,
      }

      const validationRows: Array<Array<string | number>> = [
        ['口径说明'],
        ['订单范围', '仅 status = 已下单，已取消订单不计入'],
        ['订单金额', '按订单行 subtotal 的下单价格快照累计'],
        ['盘点金额', '按盘点明细 countedQty × 盘点价格快照累计'],
        ['数量公式', '期初结存数量 + 本期领货数量 - 期末实盘数量'],
        ['金额公式', '期初结存金额 + 本期领货金额 - 期末盘点金额'],
        ['全场盘点', '商品未出现在全场盘点明细时，实盘数量按0处理'],
        ['指定商品盘点', '商品未出现在指定商品盘点明细时，标记未盘，不按0处理'],
        [],
        ['期初结存数量', dataset.previousClosingQty ?? '无期初结存'],
        ['期初结存金额', dataset.previousClosingAmount ?? '无期初结存'],
        ['本期领货数量', dataset.orderItemCount],
        ['本期领货金额', dataset.orderAmount],
        ['本期可用数量', dataset.availableQty ?? '无期初结存'],
        ['本期可用金额', dataset.availableAmount ?? '无期初结存'],
        ['期末盘点数量', dataset.countedQty ?? '数据不完整'],
        ['期末盘点金额', dataset.countedAmount],
        ['本期消耗数量', dataset.consumedQty ?? '数据不完整'],
        ['本期消耗金额', dataset.consumedAmount ?? '数据不完整'],
        ['数据状态', dataset.statusText],
      ]
      const validationSheet = XLSX.utils.aoa_to_sheet(validationRows)
      validationSheet['!cols'] = [{ wch: 20 }, { wch: 56 }]

      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, summarySheet, '对账汇总')
      XLSX.utils.book_append_sheet(workbook, detailSheet, '商品明细')
      XLSX.utils.book_append_sheet(workbook, validationSheet, '口径与校验')
      XLSX.writeFile(
        workbook,
        `盘点对账_${storeName}_${fileDateKey(period.startDate, period.endDate)}_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`,
      )
      setReconcileOpen(false)
      message.success('已导出盘点对账表')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出盘点对账表失败')
    } finally {
      setReconcileExporting(false)
    }
  }

  const selectedCountDoc =
    reconcileDocs.find((document) => document.countNo === selectedCountNo) || null
  const selectedStoreName =
    stores.find((store) => store.id === storeId)?.name || ''

  return (
    <>
      <PageHeader
        title="下单统计"
        subtitle="页面展示整月统计；导出范围和盘点对账可单独选择整月或半月，导出文件会校验汇总与明细是否一致。"
      />
      <div className="filter-bar">
        <Select
          allowClear
          placeholder="全部门店"
          style={{ width: 180 }}
          value={storeId || undefined}
          options={stores.map((s) => ({ value: s.id, label: s.name }))}
          onChange={(value) => setStoreId(value || '')}
        />
        <DatePicker
          picker="month"
          allowClear={false}
          value={month}
          onChange={(value) => {
            if (value) setMonth(value)
          }}
        />
        <Space>
          <span style={{ color: '#6b7280' }}>导出/对账范围</span>
          <Select<ExportScope>
            style={{ width: 140 }}
            value={exportScope}
            options={exportScopeOptions}
            onChange={setExportScope}
          />
        </Space>
        <Button type="primary" icon={<SearchOutlined />} loading={loading} onClick={load}>
          查询
        </Button>
        <Button
          icon={<DownloadOutlined />}
          loading={exporting}
          onClick={exportExcel}
        >
          导出数据
        </Button>
        <Button
          icon={<DownloadOutlined />}
          loading={reconcilePreparing}
          disabled={loading}
          onClick={openReconciliation}
        >
          生成盘点对账
        </Button>
      </div>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={8}>
          <Card className="panel-card">
            <Statistic title="商品种类" value={stats?.kindCount || 0} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card className="panel-card">
            <Statistic title="累计件数" value={stats?.itemCount || 0} />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card className="panel-card">
            <Statistic
              title="订货金额"
              value={stats?.totalAmount || 0}
              precision={2}
              prefix="¥"
              valueStyle={{ color: '#e8542e' }}
            />
          </Card>
        </Col>
      </Row>
      <div className="panel-card">
        <Tabs
          items={(stats?.groups || []).map((group) => {
            return {
              key: group.categoryKey,
              label: group.categoryName || group.categoryKey,
              children: (
                <Table
                  rowKey="productId"
                  size="small"
                  dataSource={group.items || []}
                  pagination={false}
                  locale={{ emptyText: '该分类暂无下单数据' }}
                  columns={[
                    { title: '商品', dataIndex: 'name' },
                    { title: '规格', dataIndex: 'spec' },
                    {
                      title: '累计份数',
                      dataIndex: 'qty',
                      align: 'right',
                      render: (value: number, record) => (
                        <Space>
                          <strong>{value}</strong>
                          <span style={{ color: '#9ca3af' }}>{record.unit}</span>
                        </Space>
                      ),
                    },
                    {
                      title: '单价',
                      dataIndex: 'price',
                      width: 110,
                      align: 'right',
                      render: (value: number) => `¥${Number(value || 0).toFixed(2)}`,
                    },
                    {
                      title: '1–15 号',
                      dataIndex: 'early',
                      width: 160,
                      render: (_, record) => renderSegment(record.early, record.unit),
                    },
                    {
                      title: '16 号–月末',
                      dataIndex: 'late',
                      width: 160,
                      render: (_, record) => renderSegment(record.late, record.unit),
                    },
                    {
                      title: '合计金额',
                      dataIndex: 'amount',
                      width: 120,
                      align: 'right',
                      render: (value: number) => (
                        <strong style={{ color: '#e8542e' }}>
                          ¥{Number(value || 0).toFixed(2)}
                        </strong>
                      ),
                    },
                    {
                      title: '操作',
                      width: 140,
                      render: (_, record) => (
                        <Button type="link" size="small" onClick={() => openStoreDetail(record.productId)}>
                          门店明细
                        </Button>
                      ),
                    },
                  ]}
                />
              ),
            }
          })}
        />
      </div>
      <Modal
        title={storeDetail ? `${storeDetail.productName} · 各门店下单份数` : '门店明细'}
        open={!!storeDetail}
        onCancel={() => setStoreDetail(null)}
        footer={null}
        width={560}
      >
        {storeDetail ? (
          <Table
            rowKey="storeId"
            size="small"
            dataSource={storeDetail.list}
            pagination={false}
            columns={[
              { title: '门店编号', dataIndex: 'storeCode', width: 120 },
              { title: '门店', dataIndex: 'storeName' },
              {
                title: '份数',
                dataIndex: 'qty',
                align: 'right',
                render: (value: number) => (
                  <Tag color={value > 0 ? 'orange' : 'default'}>{value}</Tag>
                ),
              },
            ]}
          />
        ) : null}
      </Modal>
      <Modal
        title="生成半月盘点对账表"
        open={reconcileOpen}
        onCancel={() => setReconcileOpen(false)}
        width={1180}
        footer={[
          <Button key="cancel" onClick={() => setReconcileOpen(false)}>
            取消
          </Button>,
          <Button
            key="export"
            type="primary"
            loading={reconcileExporting}
            disabled={!reconcilePreview || reconcilePreviewLoading}
            onClick={exportReconciliation}
          >
            导出对账表
          </Button>,
        ]}
      >
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Alert
            type={
              reconcilePreview?.statusText === '数据完整'
                ? 'success'
                : 'warning'
            }
            showIcon
            message={
              reconcilePreviewLoading
                ? '正在计算商品结转明细'
                : reconcilePreview?.statusText ||
                  (previousCountDoc
                    ? '期初盘点已加载'
                    : '没有找到期初盘点单')
            }
            description="本期消耗 = 期初结存 + 本期领货 - 期末盘点；缺失数据显示为“未盘”，不会按0代替。"
          />
          <Descriptions column={2} size="small" bordered>
            <Descriptions.Item label="门店">
              {selectedStoreName || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="统计区间">
              {periodFor().startDate} 至 {periodFor().endDate}
            </Descriptions.Item>
            <Descriptions.Item label="统计口径">
              {periodFor().label}
            </Descriptions.Item>
            <Descriptions.Item label="期初盘点">
              {previousCountDoc
                ? `${previousCountDoc.date} · ${previousCountDoc.countNo}`
                : '无'}
            </Descriptions.Item>
          </Descriptions>
          <div>
            <div style={{ marginBottom: 8, fontWeight: 600 }}>期末盘点单</div>
            <Select
              style={{ width: '100%' }}
              value={selectedCountNo || undefined}
              placeholder="请选择盘点单"
              options={reconcileDocs.map((document) => ({
                value: document.countNo,
                label: `${document.date} · ${document.countNo} · ${document.itemCount} 项 · ${document.operator || '未知操作人'}`,
              }))}
              onChange={setSelectedCountNo}
            />
            {selectedCountDoc ? (
              <div style={{ marginTop: 8, color: '#6b7280', fontSize: 12 }}>
                已选择 {selectedCountDoc.date} 的盘点单，包含{' '}
                {selectedCountDoc.itemCount} 项商品。
              </div>
            ) : null}
          </div>
          {reconcilePreview ? (
            <>
              <Descriptions column={2} size="small" bordered>
                <Descriptions.Item label="期初结存数量">
                  {reconcilePreview.previousClosingQty ?? '无期初结存'}
                </Descriptions.Item>
                <Descriptions.Item label="期初结存金额">
                  {reconcilePreview.previousClosingAmount === null
                    ? '无期初结存'
                    : `¥${reconcilePreview.previousClosingAmount.toFixed(2)}`}
                </Descriptions.Item>
                <Descriptions.Item label="本期领货金额">
                  ¥{reconcilePreview.orderAmount.toFixed(2)}
                </Descriptions.Item>
                <Descriptions.Item label="本期可用金额">
                  {reconcilePreview.availableAmount === null
                    ? '无期初结存'
                    : `¥${reconcilePreview.availableAmount.toFixed(2)}`}
                </Descriptions.Item>
                <Descriptions.Item label="期末盘点金额">
                  ¥{reconcilePreview.countedAmount.toFixed(2)}
                </Descriptions.Item>
                <Descriptions.Item label="本期消耗金额">
                  {reconcilePreview.consumedAmount === null
                    ? '数据不完整'
                    : `¥${reconcilePreview.consumedAmount.toFixed(2)}`}
                </Descriptions.Item>
              </Descriptions>
              <Table
                rowKey="productId"
                size="small"
                loading={reconcilePreviewLoading}
                dataSource={reconcilePreview.rows}
                pagination={{ pageSize: 8, showSizeChanger: false }}
                scroll={{ x: 1650, y: 320 }}
                columns={[
                  { title: '分类', dataIndex: 'categoryName', width: 100 },
                  { title: '商品', dataIndex: 'productName', width: 150 },
                  { title: '单位', dataIndex: 'unit', width: 70 },
                  {
                    title: '期初数量',
                    dataIndex: 'openingQty',
                    width: 100,
                    align: 'right',
                    render: (value: number | null) => value ?? '未盘',
                  },
                  {
                    title: '期初金额',
                    dataIndex: 'openingAmount',
                    width: 110,
                    align: 'right',
                    render: (value: number | null) =>
                      value === null ? '未盘' : `¥${value.toFixed(2)}`,
                  },
                  {
                    title: '本期领货数',
                    dataIndex: 'orderQty',
                    width: 110,
                    align: 'right',
                  },
                  {
                    title: '本期领货金额',
                    dataIndex: 'orderAmount',
                    width: 120,
                    align: 'right',
                    render: (value: number) => `¥${value.toFixed(2)}`,
                  },
                  {
                    title: '可用数量',
                    dataIndex: 'availableQty',
                    width: 100,
                    align: 'right',
                    render: (value: number | null) => value ?? '未盘',
                  },
                  {
                    title: '可用金额',
                    dataIndex: 'availableAmount',
                    width: 110,
                    align: 'right',
                    render: (value: number | null) =>
                      value === null ? '未盘' : `¥${value.toFixed(2)}`,
                  },
                  {
                    title: '期末实盘数',
                    dataIndex: 'countedQty',
                    width: 110,
                    align: 'right',
                    render: (value: number | null) => value ?? '未盘',
                  },
                  {
                    title: '期末金额',
                    dataIndex: 'countedAmount',
                    width: 110,
                    align: 'right',
                    render: (value: number | null) =>
                      value === null ? '未盘' : `¥${value.toFixed(2)}`,
                  },
                  {
                    title: '本期消耗数',
                    dataIndex: 'consumedQty',
                    width: 110,
                    align: 'right',
                    render: (value: number | null) => value ?? '数据不完整',
                  },
                  {
                    title: '本期消耗金额',
                    dataIndex: 'consumedAmount',
                    width: 130,
                    align: 'right',
                    render: (value: number | null) =>
                      value === null ? '数据不完整' : `¥${value.toFixed(2)}`,
                  },
                  {
                    title: '状态',
                    dataIndex: 'status',
                    width: 150,
                    render: (value: CarryStatus) => {
                      const status = carryStatusMeta(value)
                      return <Tag color={status.color}>{status.label}</Tag>
                    },
                  },
                ]}
              />
            </>
          ) : (
            <Alert
              type="info"
              showIcon
              message={
                reconcilePreviewLoading
                  ? '正在加载商品明细...'
                  : '选择盘点单后自动计算商品结转'
              }
            />
          )}
        </Space>
      </Modal>
    </>
  )
}
