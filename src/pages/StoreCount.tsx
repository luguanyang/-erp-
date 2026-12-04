import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type Key,
} from 'react'
import {
  Button,
  Checkbox,
  DatePicker,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  message,
} from 'antd'
import {
  DownloadOutlined,
  ClearOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  PrinterOutlined,
  RollbackOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import dayjs, { type Dayjs } from 'dayjs'
import { api } from '../api'
import PageHeader from '../components/PageHeader'
import type {
  CategoryItem,
  StoreCountDocumentDetail,
  StoreCountDocumentSummary,
  StoreCountLogItem,
  StoreItem,
  StoreStockItem,
} from '../types'
import StoreCountVoucherPrint from '../components/StoreCountVoucherPrint'
import {
  buildStoreCountDetailExportRows,
  buildStoreCountListExportRows,
} from '../utils/storeCountExport'

interface StockFilters {
  storeId: string
  category: string
  subcategory: string
  keyword: string
}

interface LogFilters {
  storeId: string
  keyword: string
  range: [Dayjs, Dayjs] | null
  // 基准月份：日期快捷按钮按它计算，默认本月。
  month: Dayjs
}

interface CorrectionForm {
  counted: number
  remark?: string
}

interface BatchCountRow extends StoreStockItem {
  countedInput: number | null
}

interface DocumentFilters {
  storeId: string
  status: string
  keyword: string
  range: [Dayjs, Dayjs] | null
  // 基准月份：日期快捷按钮按它计算，默认本月。
  month: Dayjs
}

function diffText(value: number | null) {
  if (value === null) return '-'
  return value > 0 ? `+${value}` : String(value)
}

function moneyText(value: number | null | undefined) {
  return `¥${Number(value || 0).toFixed(2)}`
}

/** 数量展示：最多 3 位小数，避免浮点长尾（如 639.1000000000001）。 */
function qtyText(value: number | null | undefined) {
  const amount = Number(value || 0)
  return String(Math.round(amount * 1000) / 1000)
}

function diffColor(value: number | null | undefined) {
  const amount = Number(value || 0)
  if (amount > 0) return 'var(--success)'
  if (amount < 0) return 'var(--danger)'
  return 'inherit'
}

function createCountRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/** 表尾合计单元格右对齐（antd 的 Summary.Cell 不支持 style，用内层 div 对齐）。 */
const summaryRight: CSSProperties = { textAlign: 'right' }

/** 区间正好是同一天时返回该天，否则返回 null（单日选择器只回显单日）。 */
function singleDayOf(range: [Dayjs, Dayjs] | null) {
  if (!range) return null
  return range[0].isSame(range[1], 'day') ? range[0] : null
}

interface DateRangePreset {
  key: string
  label: string
  range: [Dayjs, Dayjs]
  // 「本月」需要连基准月份一起回到今天所在月，其余按钮沿用当前基准月份。
  baseMonth?: Dayjs
}

// 门店习惯一个月盘两次（1–15 号、16 号–月末），快捷按钮跟着所选「基准月份」走。
function buildMonthPresets(
  month: Dayjs,
  today: Dayjs = dayjs(),
): DateRangePreset[] {
  const monthStart = month.startOf('month')
  const monthEnd = month.endOf('month')
  return [
    {
      key: 'this-month',
      label: '本月',
      range: [today.startOf('month'), today.endOf('month')],
      baseMonth: today,
    },
    {
      key: 'first-half',
      label: '1–15 号',
      range: [monthStart, monthStart.date(15)],
    },
    {
      key: 'second-half',
      label: '16 号–月末',
      range: [monthStart.date(16), monthEnd],
    },
  ]
}

function MonthDatePresets({
  month,
  value,
  onPickMonth,
  onPick,
}: {
  month: Dayjs
  value: [Dayjs, Dayjs] | null
  onPickMonth: (month: Dayjs) => void
  onPick: (range: [Dayjs, Dayjs], baseMonth?: Dayjs) => void
}) {
  const presets = buildMonthPresets(month)
  const activeKey = value
    ? presets.find(
        (preset) =>
          preset.range[0].isSame(value[0], 'day') &&
          preset.range[1].isSame(value[1], 'day'),
      )?.key
    : undefined
  return (
    <Space size={4} wrap>
      <DatePicker
        picker="month"
        allowClear={false}
        value={month}
        format="YYYY年M月"
        style={{ width: 130 }}
        onChange={(next) => {
          if (next) onPickMonth(next)
        }}
      />
      {presets.map((preset) => (
        <Button
          key={preset.key}
          size="small"
          type={activeKey === preset.key ? 'primary' : 'default'}
          onClick={() => onPick(preset.range, preset.baseMonth)}
        >
          {preset.label}
        </Button>
      ))}
    </Space>
  )
}

export default function StoreCount() {
  const [stores, setStores] = useState<StoreItem[]>([])
  const [categories, setCategories] = useState<CategoryItem[]>([])
  const [activeTab, setActiveTab] = useState('stock')

  const [stockList, setStockList] = useState<StoreStockItem[]>([])
  const [stockLoading, setStockLoading] = useState(false)
  const [stockPage, setStockPage] = useState(1)
  const [stockPageSize, setStockPageSize] = useState(20)
  const [stockTotal, setStockTotal] = useState(0)
  const [stockFilters, setStockFilters] = useState<StockFilters>({
    storeId: '',
    category: '',
    subcategory: '',
    keyword: '',
  })

  const [logList, setLogList] = useState<StoreCountLogItem[]>([])
  const [logLoading, setLogLoading] = useState(false)
  const [logPage, setLogPage] = useState(1)
  const [logPageSize, setLogPageSize] = useState(20)
  const [logTotal, setLogTotal] = useState(0)
  const [logFilters, setLogFilters] = useState<LogFilters>({
    storeId: '',
    keyword: '',
    range: null,
    month: dayjs(),
  })

  const [correctionForm] = Form.useForm<CorrectionForm>()
  const [correction, setCorrection] = useState<{
    id: string
    productName: string
    counted: number
  } | null>(null)
  const [correctionSaving, setCorrectionSaving] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [batchLoading, setBatchLoading] = useState(false)
  const [batchSaving, setBatchSaving] = useState(false)
  const [batchDate, setBatchDate] = useState<Dayjs>(dayjs())
  const [batchRemark, setBatchRemark] = useState('')
  const [batchFilters, setBatchFilters] = useState({
    category: '',
    subcategory: '',
    keyword: '',
  })
  const [batchRows, setBatchRows] = useState<BatchCountRow[]>([])
  const [batchScope, setBatchScope] = useState<'all' | 'selected'>('all')
  const [batchIncludeZero, setBatchIncludeZero] = useState(true)
  const [batchOnlyBusiness, setBatchOnlyBusiness] = useState(false)
  const [batchSelectedKeys, setBatchSelectedKeys] = useState<Key[]>([])
  const batchRequestIdRef = useRef('')
  const batchInputsRef = useRef<Record<string, number | null>>({})
  const stockRequestSeqRef = useRef(0)
  const logRequestSeqRef = useRef(0)
  const documentRequestSeqRef = useRef(0)
  const resetBatchRequestId = () => {
    batchRequestIdRef.current = createCountRequestId()
  }
  const [docList, setDocList] = useState<StoreCountDocumentSummary[]>([])
  const [docLoading, setDocLoading] = useState(false)
  const [docPage, setDocPage] = useState(1)
  const [docPageSize, setDocPageSize] = useState(20)
  const [docTotal, setDocTotal] = useState(0)
  const [docFilters, setDocFilters] = useState<DocumentFilters>({
    storeId: '',
    status: '',
    keyword: '',
    range: null,
    month: dayjs(),
  })
  const [docDetail, setDocDetail] = useState<StoreCountDocumentDetail | null>(null)
  const [docDetailLoading, setDocDetailLoading] = useState(false)
  const [docActionLoading, setDocActionLoading] = useState(false)
  const [docExporting, setDocExporting] = useState(false)
  const [voucherOpen, setVoucherOpen] = useState(false)
  const [voucherDocument, setVoucherDocument] =
    useState<StoreCountDocumentDetail | null>(null)

  const loadStores = useCallback(async () => {
    const res = await api.storeList()
    setStores(res.list)
    const firstId = res.list[0]?.id || ''
    setStockFilters((current) => ({
      ...current,
      storeId: current.storeId || firstId,
    }))
    setLogFilters((current) => ({
      ...current,
      storeId: current.storeId || firstId,
    }))
    setDocFilters((current) => ({
      ...current,
      storeId: current.storeId || firstId,
    }))
  }, [])

  const loadStock = useCallback(async () => {
    if (!stockFilters.storeId) return
    const requestSeq = stockRequestSeqRef.current + 1
    stockRequestSeqRef.current = requestSeq
    setStockLoading(true)
    try {
      const res = await api.storeStockList({
        page: stockPage,
        pageSize: stockPageSize,
        ...stockFilters,
      })
      if (requestSeq !== stockRequestSeqRef.current) return
      setStockList(res.list)
      setStockTotal(res.total)
    } catch (err) {
      if (requestSeq !== stockRequestSeqRef.current) return
      message.error(err instanceof Error ? err.message : '加载门店库存失败')
    } finally {
      if (requestSeq === stockRequestSeqRef.current) setStockLoading(false)
    }
  }, [stockFilters, stockPage, stockPageSize])

  const loadLogs = useCallback(async () => {
    if (!logFilters.storeId) return
    const requestSeq = logRequestSeqRef.current + 1
    logRequestSeqRef.current = requestSeq
    setLogLoading(true)
    try {
      const res = await api.storeCountLogList({
        page: logPage,
        pageSize: logPageSize,
        storeId: logFilters.storeId,
        keyword: logFilters.keyword,
        startDate: logFilters.range?.[0]
          ? logFilters.range[0].format('YYYY-MM-DD')
          : undefined,
        endDate: logFilters.range?.[1]
          ? logFilters.range[1].format('YYYY-MM-DD')
          : undefined,
      })
      if (requestSeq !== logRequestSeqRef.current) return
      setLogList(res.list)
      setLogTotal(res.total)
    } catch (err) {
      if (requestSeq !== logRequestSeqRef.current) return
      message.error(err instanceof Error ? err.message : '加载盘点记录失败')
    } finally {
      if (requestSeq === logRequestSeqRef.current) setLogLoading(false)
    }
  }, [logFilters, logPage, logPageSize])

  const loadDocuments = useCallback(async () => {
    const requestSeq = documentRequestSeqRef.current + 1
    documentRequestSeqRef.current = requestSeq
    setDocLoading(true)
    try {
      const res = await api.storeCountDocumentList({
        page: docPage,
        pageSize: docPageSize,
        storeId: docFilters.storeId || undefined,
        status: docFilters.status || undefined,
        keyword: docFilters.keyword,
        startDate: docFilters.range?.[0]
          ? docFilters.range[0].format('YYYY-MM-DD')
          : undefined,
        endDate: docFilters.range?.[1]
          ? docFilters.range[1].format('YYYY-MM-DD')
          : undefined,
      })
      if (requestSeq !== documentRequestSeqRef.current) return
      setDocList(res.list)
      setDocTotal(res.total)
    } catch (err) {
      if (requestSeq !== documentRequestSeqRef.current) return
      message.error(err instanceof Error ? err.message : '加载盘点单失败')
    } finally {
      if (requestSeq === documentRequestSeqRef.current) setDocLoading(false)
    }
  }, [docFilters, docPage, docPageSize])

  useEffect(() => {
    loadStores().catch((err) =>
      message.error(err instanceof Error ? err.message : '加载门店失败'),
    )
    api
      .categoryList()
      .then((res) => setCategories(res.list))
      .catch(() => undefined)
  }, [loadStores])

  useEffect(() => {
    loadStock()
  }, [loadStock])

  useEffect(() => {
    loadLogs()
  }, [loadLogs])

  useEffect(() => {
    loadDocuments()
  }, [loadDocuments])

  useEffect(() => {
    setStockPage(1)
  }, [stockFilters])

  useEffect(() => {
    setLogPage(1)
  }, [logFilters])

  useEffect(() => {
    setDocPage(1)
  }, [docFilters])

  const currentCategory = categories.find(
    (category) => category.key === stockFilters.category,
  )
  const batchCategory = categories.find(
    (category) => category.key === batchFilters.category,
  )

  const loadBatchRows = useCallback(
    async (
      filters = batchFilters,
      options?: { includeZero?: boolean; onlyBusiness?: boolean },
    ) => {
      if (!stockFilters.storeId) return
      const includeZero = options?.includeZero ?? batchIncludeZero
      const onlyBusiness = options?.onlyBusiness ?? batchOnlyBusiness
      setBatchLoading(true)
      try {
        const list: StoreStockItem[] = []
        let nextPage = 1
        let totalCount = 1
        do {
          const res = await api.storeStockList({
            storeId: stockFilters.storeId,
            page: nextPage,
            pageSize: 200,
            ...filters,
          })
          list.push(...res.list)
          totalCount = res.total
          nextPage += 1
        } while (list.length < totalCount && nextPage <= 100)
        setBatchRows(
          list
            .filter((item) => includeZero || Number(item.bookQty || 0) !== 0)
            .filter(
              (item) =>
                !onlyBusiness ||
                !!item.lastLogId ||
                Number(item.bookQty || 0) !== 0,
            )
            .map((item) => ({
              ...item,
              countedInput: Object.prototype.hasOwnProperty.call(
                batchInputsRef.current,
                item.productId,
              )
                ? batchInputsRef.current[item.productId]
                : null,
            })),
        )
        setBatchSelectedKeys([])
      } catch (err) {
        message.error(err instanceof Error ? err.message : '加载盘点商品失败')
      } finally {
        setBatchLoading(false)
      }
    },
    [batchFilters, batchIncludeZero, batchOnlyBusiness, stockFilters.storeId],
  )

  async function openBatchCount() {
    if (!stockFilters.storeId) {
      message.warning('请先选择门店')
      return
    }
    const nextDate = dayjs()
    const begin = async () => {
      const nextFilters = { category: '', subcategory: '', keyword: '' }
      batchRequestIdRef.current = createCountRequestId()
      batchInputsRef.current = {}
      setBatchDate(nextDate)
      setBatchRemark('')
      setBatchFilters(nextFilters)
      setBatchScope('all')
      setBatchIncludeZero(true)
      setBatchOnlyBusiness(false)
      setBatchSelectedKeys([])
      setBatchOpen(true)
      await loadBatchRows(nextFilters)
    }
    try {
      const exists = await api.storeCountDocumentList({
        storeId: stockFilters.storeId,
        status: 'active',
        startDate: nextDate.format('YYYY-MM-DD'),
        endDate: nextDate.format('YYYY-MM-DD'),
        page: 1,
        pageSize: 1,
      })
      if (!exists.total) {
        await begin()
        return
      }
      message.warning('该门店今天已有盘点单，请使用“修改实盘”或先作废原盘点单')
    } catch {
      await begin()
    }
  }

  function fillBatchBookStock() {
    resetBatchRequestId()
    const nextInputs = { ...batchInputsRef.current }
    batchRows.forEach((row) => {
      nextInputs[row.productId] = Number(row.bookQty || 0)
    })
    batchInputsRef.current = nextInputs
    setBatchRows((rows) =>
      rows.map((row) => ({ ...row, countedInput: Number(row.bookQty || 0) })),
    )
  }

  function clearBatchInputs() {
    resetBatchRequestId()
    batchInputsRef.current = {}
    setBatchRows((rows) => rows.map((row) => ({ ...row, countedInput: null })))
    setBatchSelectedKeys([])
  }

  async function submitBatchCount() {
    if (!stockFilters.storeId) return
    const hasProductFilters = !!(
      batchFilters.category ||
      batchFilters.subcategory ||
      batchFilters.keyword.trim()
    )
    if (batchScope === 'all' && hasProductFilters) {
      message.warning('当前存在商品筛选，请切换为“指定商品”后保存')
      return
    }
    if (batchScope === 'all') {
      const missingCount = batchRows.filter(
        (row) =>
          row.countedInput === null ||
          row.countedInput === undefined ||
          !Number.isFinite(Number(row.countedInput)),
      ).length
      if (missingCount > 0) {
        message.warning(
          `全场盘点还有 ${missingCount} 项未填写，可先点“按账面库存填入”再调整`,
        )
        return
      }
    }
    const selectedSet = new Set(batchSelectedKeys.map(String))
    const items = batchRows
      .filter((row) => batchScope === 'all' || selectedSet.has(row.productId))
      .filter(
        (row) =>
          row.countedInput !== null &&
          row.countedInput !== undefined &&
          Number.isFinite(Number(row.countedInput)),
      )
      .map((row) => ({
        productId: row.productId,
        counted: Math.max(0, Number(row.countedInput)),
      }))
    if (!items.length) {
      message.warning('请至少填写一个商品的实盘数')
      return
    }
    setBatchSaving(true)
    const requestId = batchRequestIdRef.current || createCountRequestId()
    batchRequestIdRef.current = requestId
    try {
      const result = await api.storeCountSave({
        storeId: stockFilters.storeId,
        date: batchDate.format('YYYY-MM-DD'),
        requestId,
        remark: batchRemark,
        scopeType: batchScope,
        includeZero: batchIncludeZero,
        onlyBusiness: batchOnlyBusiness,
        items,
      })
      message.success(`盘点保存成功，共 ${result.handled} 个商品`)
      batchRequestIdRef.current = ''
      batchInputsRef.current = {}
      setBatchOpen(false)
      await Promise.all([loadStock(), loadLogs(), loadDocuments()])
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存盘点失败')
    } finally {
      setBatchSaving(false)
    }
  }

  async function openDocumentDetail(record: StoreCountDocumentSummary) {
    setDocDetailLoading(true)
    try {
      const res = await api.storeCountDocumentDetail(record.countNo)
      setDocDetail(res)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载盘点单详情失败')
    } finally {
      setDocDetailLoading(false)
    }
  }

  async function openDocumentVoucher(record: StoreCountDocumentSummary) {
    setDocActionLoading(true)
    try {
      const detail = await api.storeCountDocumentDetail(record.countNo)
      setVoucherDocument(detail)
      setVoucherOpen(true)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载盘点单失败')
    } finally {
      setDocActionLoading(false)
    }
  }

  async function exportDocument(record: StoreCountDocumentSummary) {
    setDocActionLoading(true)
    try {
      const detail = await api.storeCountDocumentDetail(record.countNo)
      const document = detail.document || record
      const XLSX = await import('xlsx')
      const rows = buildStoreCountDetailExportRows(
        record,
        detail,
        dayjs().format('YYYY-MM-DD HH:mm:ss'),
      )
      const sheet = XLSX.utils.aoa_to_sheet(rows)
      sheet['!cols'] = [
        { wch: 8 },
        { wch: 22 },
        { wch: 14 },
        { wch: 8 },
        { wch: 16 },
        { wch: 16 },
        { wch: 12 },
        { wch: 14 },
        { wch: 12 },
        { wch: 14 },
        { wch: 12 },
        { wch: 12 },
        { wch: 14 },
        { wch: 14 },
        { wch: 24 },
      ]
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, sheet, '盘点单明细')
      XLSX.writeFile(
        workbook,
        `${record.countNo || document.countNo || '门店盘点单'}.xlsx`,
      )
      const diffItemCount = detail.items.filter(
        (item) => Number(item.diff || 0) !== 0,
      ).length
      message.success(`盘点单明细已导出（${diffItemCount} 项有差异商品）`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出盘点单明细失败')
    } finally {
      setDocActionLoading(false)
    }
  }

  // 导出当前筛选条件下的全部盘点单（跨分页），与「订单」「下单统计」的导出习惯一致。
  async function exportDocumentList() {
    setDocExporting(true)
    try {
      const pageSize = 200
      const rows: StoreCountDocumentSummary[] = []
      let page = 1
      let total = 0
      do {
        const res = await api.storeCountDocumentList({
          page,
          pageSize,
          storeId: docFilters.storeId || undefined,
          status: docFilters.status || undefined,
          keyword: docFilters.keyword,
          startDate: docFilters.range?.[0]
            ? docFilters.range[0].format('YYYY-MM-DD')
            : undefined,
          endDate: docFilters.range?.[1]
            ? docFilters.range[1].format('YYYY-MM-DD')
            : undefined,
        })
        rows.push(...res.list)
        total = res.total
        page += 1
      } while (rows.length < total && page <= 100)

      if (!rows.length) {
        message.warning('当前筛选条件下没有盘点单')
        return
      }

      const storeName = docFilters.storeId
        ? stores.find((store) => store.id === docFilters.storeId)?.name ||
          docFilters.storeId
        : '全部门店'
      const rangeText =
        docFilters.range?.[0] && docFilters.range?.[1]
          ? `${docFilters.range[0].format('YYYY-MM-DD')} 至 ${docFilters.range[1].format('YYYY-MM-DD')}`
          : '全部日期'
      const XLSX = await import('xlsx')
      const exportTime = dayjs()
      const aoa = buildStoreCountListExportRows(rows, {
        storeName,
        status: docFilters.status,
        rangeText,
        keyword: docFilters.keyword,
        exportedAt: exportTime.format('YYYY-MM-DD HH:mm:ss'),
      })
      const sheet = XLSX.utils.aoa_to_sheet(aoa)
      sheet['!cols'] = [
        { wch: 24 },
        { wch: 12 },
        { wch: 22 },
        { wch: 10 },
        { wch: 8 },
        { wch: 12 },
        { wch: 12 },
        { wch: 14 },
        { wch: 14 },
        { wch: 12 },
        { wch: 12 },
        { wch: 12 },
        { wch: 12 },
        { wch: 10 },
        { wch: 14 },
        { wch: 18 },
      ]
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, sheet, '盘点单列表')
      XLSX.writeFile(
        workbook,
        `门店盘点单_${exportTime.format('YYYYMMDD_HHmmss')}.xlsx`,
      )
      message.success(`已导出 ${rows.length} 张盘点单`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出盘点单列表失败')
    } finally {
      setDocExporting(false)
    }
  }

  function confirmVoidDocument(record: StoreCountDocumentSummary) {
    Modal.confirm({
      title: `作废盘点单「${record.countNo}」？`,
      content:
        '仅当该单据仍是每个商品最近一次盘点时才能作废；作废后门店库存恢复到盘点前数量。',
      okText: '确认作废',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        setDocActionLoading(true)
        try {
          await api.storeCountDocumentVoid(record.countNo)
          message.success('盘点单已作废')
          await Promise.all([loadStock(), loadLogs(), loadDocuments()])
        } catch (err) {
          message.error(err instanceof Error ? err.message : '作废失败')
        } finally {
          setDocActionLoading(false)
        }
      },
    })
  }

  function openCorrection(
    id: string,
    productName: string,
    counted: number | null,
  ) {
    if (!id) {
      message.info('该商品还没有盘点记录，请由门店账号先提交盘点')
      return
    }
    const value = Number(counted ?? 0)
    setCorrection({ id, productName, counted: value })
    correctionForm.setFieldsValue({
      counted: value,
      remark: '',
    })
  }

  async function submitCorrection(values: CorrectionForm) {
    if (!correction) return
    setCorrectionSaving(true)
    try {
      await api.storeCountUpdate({
        id: correction.id,
        counted: values.counted,
        remark: values.remark,
      })
      message.success('实盘数已修正')
      setCorrection(null)
      await Promise.all([loadStock(), loadLogs(), loadDocuments()])
    } catch (err) {
      message.error(err instanceof Error ? err.message : '修正失败')
    } finally {
      setCorrectionSaving(false)
    }
  }

  // 盘点单详情弹窗的合计：金额取单据里已存的下单价格快照。
  const detailTotals = (docDetail ? docDetail.items : []).reduce(
    (totals, item) => {
      const price = Number(item.price || 0)
      totals.book += Number(item.bookQty || 0)
      totals.counted += Number(item.countedQty || 0)
      totals.diff += Number(item.diff || 0)
      totals.carryAmount += Number(item.carryAmount || 0)
      totals.orderAmount += Number(item.orderAmount || 0)
      totals.bookAmount += Number(
        item.bookAmount !== undefined
          ? item.bookAmount
          : Number(item.bookQty || 0) * price,
      )
      totals.countedAmount += Number(
        item.countedAmount !== undefined
          ? item.countedAmount
          : Number(item.countedQty || 0) * price,
      )
      totals.amount += Number(item.amount || 0)
      return totals
    },
    {
      book: 0,
      counted: 0,
      diff: 0,
      carryAmount: 0,
      orderAmount: 0,
      bookAmount: 0,
      countedAmount: 0,
      amount: 0,
    },
  )
  const detailItemCount = docDetail ? docDetail.items.length : 0
  const detailPeriod =
    docDetail && (docDetail.document.periodStart || docDetail.document.periodEnd)
      ? `${docDetail.document.periodStart || docDetail.document.date} ~ ${
          docDetail.document.periodEnd || docDetail.document.date
        }`
      : docDetail
        ? docDetail.document.date
        : '-'

  return (
    <>
      <PageHeader
        title="门店盘点"
        subtitle="每个门店独立记录库存，门店账号提交盘点，总负责人查看和修正。"
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            disabled={!stockFilters.storeId}
            onClick={openBatchCount}
          >
            开始盘点
          </Button>
        }
      />
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'stock',
            label: '门店库存',
            children: (
              <div className="panel-card">
                <div className="filter-bar">
                  <Select
                    style={{ width: 210 }}
                    placeholder="选择门店"
                    value={stockFilters.storeId || undefined}
                    options={stores.map((store) => ({
                      value: store.id,
                      label: store.name,
                    }))}
                    onChange={(value) =>
                      setStockFilters((current) => ({
                        ...current,
                        storeId: value || '',
                      }))
                    }
                  />
                  <Select
                    allowClear
                    placeholder="全部分类"
                    style={{ width: 140 }}
                    value={stockFilters.category || undefined}
                    options={categories.map((category) => ({
                      value: category.key,
                      label: category.name,
                    }))}
                    onChange={(value) =>
                      setStockFilters((current) => ({
                        ...current,
                        category: value || '',
                        subcategory: '',
                      }))
                    }
                  />
                  <Select
                    allowClear
                    placeholder="全部子分类"
                    style={{ width: 150 }}
                    value={stockFilters.subcategory || undefined}
                    options={(currentCategory?.subcategories || []).map(
                      (subcategory) => ({
                        value: subcategory,
                        label: subcategory,
                      }),
                    )}
                    onChange={(value) =>
                      setStockFilters((current) => ({
                        ...current,
                        subcategory: value || '',
                      }))
                    }
                  />
                  <Input
                    allowClear
                    placeholder="搜索商品"
                    prefix={<SearchOutlined />}
                    style={{ width: 220 }}
                    value={stockFilters.keyword}
                    onChange={(event) =>
                      setStockFilters((current) => ({
                        ...current,
                        keyword: event.target.value,
                      }))
                    }
                  />
                  <Button type="primary" onClick={loadStock}>
                    查询
                  </Button>
                </div>
                <Spin spinning={stockLoading}>
                  <Table<StoreStockItem>
                    rowKey="id"
                    dataSource={stockList}
                    pagination={{
                      current: stockPage,
                      pageSize: stockPageSize,
                      total: stockTotal,
                      showSizeChanger: true,
                      onChange: (page, pageSize) => {
                        setStockPage(page)
                        setStockPageSize(pageSize)
                      },
                    }}
                    columns={[
                      { title: '商品', dataIndex: 'productName' },
                      { title: '规格', dataIndex: 'spec', width: 100 },
                      {
                        title: '分类',
                        dataIndex: 'categoryName',
                        width: 100,
                      },
                      { title: '单位', dataIndex: 'unit', width: 70 },
                      {
                        title: '门店库存',
                        dataIndex: 'stock',
                        width: 130,
                        align: 'right',
                        render: (value: number, record: StoreStockItem) => (
                          <Space size={4}>
                            {record.notCountedYet ? (
                              <Tag color="orange">未建账</Tag>
                            ) : null}
                            <span>{Number(value || 0)}</span>
                          </Space>
                        ),
                      },
                      {
                        title: '本月累计下单',
                        dataIndex: 'monthOrderedQty',
                        width: 110,
                        align: 'right',
                        render: (value: number) => Number(value || 0),
                      },
                      {
                        title: '最近实盘',
                        dataIndex: 'counted',
                        width: 100,
                        align: 'right',
                        render: (value: number | null) =>
                          value === null ? '-' : Number(value),
                      },
                      {
                        title: '差异',
                        dataIndex: 'diff',
                        width: 90,
                        align: 'right',
                        render: (value: number | null) => (
                          <span
                            style={{
                              fontWeight: 600,
                              color:
                                value && value > 0
                                  ? 'var(--success)'
                                  : value && value < 0
                                    ? 'var(--danger)'
                                    : 'inherit',
                            }}
                          >
                            {diffText(value)}
                          </span>
                        ),
                      },
                      {
                        title: '最近盘点时间',
                        dataIndex: 'lastCountedAt',
                        width: 180,
                        render: (value: string | Date | null) =>
                          value
                            ? dayjs(String(value)).format('YYYY-MM-DD HH:mm')
                            : '-',
                      },
                      {
                        title: '操作人',
                        dataIndex: 'lastOperator',
                        width: 100,
                      },
                      {
                        title: '操作',
                        width: 110,
                        render: (_, record) => (
                          <Button
                            type="link"
                            size="small"
                            icon={<EditOutlined />}
                            onClick={() =>
                              openCorrection(
                                record.lastLogId,
                                record.productName,
                                record.counted,
                              )
                            }
                          >
                            修改实盘
                          </Button>
                        ),
                      },
                    ]}
                  />
                </Spin>
              </div>
            ),
          },
          {
            key: 'documents',
            label: '盘点单',
            children: (
              <div className="panel-card">
                <div className="filter-bar">
                  <Select
                    allowClear
                    placeholder="全部门店"
                    style={{ width: 200 }}
                    value={docFilters.storeId || undefined}
                    options={stores.map((store) => ({
                      value: store.id,
                      label: store.name,
                    }))}
                    onChange={(value) =>
                      setDocFilters((current) => ({
                        ...current,
                        storeId: value || '',
                      }))
                    }
                  />
                  <Select
                    allowClear
                    placeholder="全部状态"
                    style={{ width: 130 }}
                    value={docFilters.status || undefined}
                    options={[
                      { value: 'active', label: '已生效' },
                      { value: 'voided', label: '已作废' },
                    ]}
                    onChange={(value) =>
                      setDocFilters((current) => ({
                        ...current,
                        status: value || '',
                      }))
                    }
                  />
                  <Input
                    allowClear
                    placeholder="搜索单据号、门店或操作人"
                    prefix={<SearchOutlined />}
                    style={{ width: 240 }}
                    value={docFilters.keyword}
                    onChange={(event) =>
                      setDocFilters((current) => ({
                        ...current,
                        keyword: event.target.value,
                      }))
                    }
                  />
                  <DatePicker
                    placeholder="选择日期"
                    style={{ width: 150 }}
                    value={singleDayOf(docFilters.range)}
                    onChange={(date) =>
                      setDocFilters((current) => ({
                        ...current,
                        // 单日筛选：区间收敛成同一天，后端仍按 startDate/endDate 过滤。
                        range: date
                          ? [date.startOf('day'), date.startOf('day')]
                          : null,
                        // 选单日后基准月份跟着该日期走，两个半月按钮才可预期。
                        month: date ? date.startOf('month') : current.month,
                      }))
                    }
                  />
                  <MonthDatePresets
                    month={docFilters.month}
                    value={docFilters.range}
                    onPickMonth={(month) =>
                      setDocFilters((current) => ({
                        ...current,
                        month,
                        range: [month.startOf('month'), month.endOf('month')],
                      }))
                    }
                    onPick={(range, baseMonth) =>
                      setDocFilters((current) => ({
                        ...current,
                        range,
                        month: baseMonth ?? current.month,
                      }))
                    }
                  />
                  <Button type="primary" onClick={loadDocuments}>
                    查询
                  </Button>
                  <Button
                    icon={<DownloadOutlined />}
                    loading={docExporting}
                    onClick={exportDocumentList}
                  >
                    导出 Excel
                  </Button>
                </div>
                <Spin spinning={docLoading}>
                  <Table<StoreCountDocumentSummary>
                    rowKey="id"
                    dataSource={docList}
                    pagination={{
                      current: docPage,
                      pageSize: docPageSize,
                      total: docTotal,
                      showSizeChanger: true,
                      onChange: (page, pageSize) => {
                        setDocPage(page)
                        setDocPageSize(pageSize)
                      },
                    }}
                    columns={[
                      { title: '盘点单号', dataIndex: 'countNo', width: 190 },
                      { title: '日期', dataIndex: 'date', width: 110 },
                      { title: '门店', dataIndex: 'storeName', width: 160 },
                      {
                        title: '范围',
                        dataIndex: 'scopeType',
                        width: 90,
                        render: (value: string) =>
                          value === 'selected' ? '指定商品' : '全场',
                      },
                      {
                        title: '商品数',
                        dataIndex: 'itemCount',
                        width: 80,
                        align: 'right',
                      },
                      {
                        title: '总数量',
                        dataIndex: 'totalCountedQty',
                        width: 90,
                        align: 'right',
                      },
                      {
                        title: '账面金额',
                        dataIndex: 'totalBookAmount',
                        width: 120,
                        align: 'right',
                        render: (value: number) => moneyText(value),
                      },
                      {
                        title: '实盘金额',
                        dataIndex: 'totalCountedAmount',
                        width: 120,
                        align: 'right',
                        render: (value: number) => (
                          <strong>{moneyText(value)}</strong>
                        ),
                      },
                      {
                        title: '差异',
                        dataIndex: 'totalDiff',
                        width: 90,
                        align: 'right',
                        render: (value: number) => (
                          <span
                            style={{
                              color:
                                value > 0
                                  ? 'var(--success)'
                                  : value < 0
                                    ? 'var(--danger)'
                                    : 'inherit',
                            }}
                          >
                            {diffText(value)}
                          </span>
                        ),
                      },
                      {
                        title: '盘盈金额',
                        dataIndex: 'gainAmount',
                        width: 110,
                        align: 'right',
                        render: (value: number) =>
                          `¥${Number(value || 0).toFixed(2)}`,
                      },
                      {
                        title: '盘亏金额',
                        dataIndex: 'lossAmount',
                        width: 110,
                        align: 'right',
                        render: (value: number) =>
                          `¥${Number(value || 0).toFixed(2)}`,
                      },
                      {
                        title: '净差异',
                        dataIndex: 'netAmount',
                        width: 110,
                        align: 'right',
                        render: (value: number) => (
                          <span
                            style={{
                              color:
                                value > 0
                                  ? 'var(--success)'
                                  : value < 0
                                    ? 'var(--danger)'
                                    : 'inherit',
                            }}
                          >
                            ¥{Number(value || 0).toFixed(2)}
                          </span>
                        ),
                      },
                      {
                        title: '状态',
                        dataIndex: 'status',
                        width: 90,
                        render: (status: string) =>
                          status === 'voided' ? (
                            <Tag color="default">已作废</Tag>
                          ) : (
                            <Tag color="green">已生效</Tag>
                          ),
                      },
                      { title: '操作人', dataIndex: 'operator', width: 100 },
                      {
                        title: '创建时间',
                        dataIndex: 'createdAt',
                        width: 170,
                        render: (value: string | Date) =>
                          dayjs(String(value)).format('YYYY-MM-DD HH:mm'),
                      },
                      {
                        title: '操作',
                        width: 260,
                        render: (_, record) => (
                          <Space size={0}>
                            <Button
                              type="link"
                              size="small"
                              icon={<EyeOutlined />}
                              onClick={() => openDocumentDetail(record)}
                            >
                              查看
                            </Button>
                            <Button
                              type="link"
                              size="small"
                              icon={<DownloadOutlined />}
                              disabled={docActionLoading}
                              onClick={() => exportDocument(record)}
                            >
                              导出明细
                            </Button>
                            <Button
                              type="link"
                              size="small"
                              icon={<PrinterOutlined />}
                              disabled={docActionLoading}
                              onClick={() => openDocumentVoucher(record)}
                            >
                              打印
                            </Button>
                            {record.status !== 'voided' ? (
                              <Button
                                type="link"
                                size="small"
                                danger
                                icon={<RollbackOutlined />}
                                disabled={docActionLoading}
                                onClick={() => confirmVoidDocument(record)}
                              >
                                作废
                              </Button>
                            ) : null}
                          </Space>
                        ),
                      },
                    ]}
                  />
                </Spin>
              </div>
            ),
          },
          {
            key: 'logs',
            label: '盘点记录',
            children: (
              <div className="panel-card">
                <div className="filter-bar">
                  <Select
                    style={{ width: 210 }}
                    placeholder="选择门店"
                    value={logFilters.storeId || undefined}
                    options={stores.map((store) => ({
                      value: store.id,
                      label: store.name,
                    }))}
                    onChange={(value) =>
                      setLogFilters((current) => ({
                        ...current,
                        storeId: value || '',
                      }))
                    }
                  />
                  <Input
                    allowClear
                    placeholder="搜索商品、操作人或盘点单号"
                    prefix={<SearchOutlined />}
                    style={{ width: 250 }}
                    value={logFilters.keyword}
                    onChange={(event) =>
                      setLogFilters((current) => ({
                        ...current,
                        keyword: event.target.value,
                      }))
                    }
                  />
                  <DatePicker
                    placeholder="选择日期"
                    style={{ width: 150 }}
                    value={singleDayOf(logFilters.range)}
                    onChange={(date) =>
                      setLogFilters((current) => ({
                        ...current,
                        // 单日筛选：区间收敛成同一天。
                        range: date
                          ? [date.startOf('day'), date.startOf('day')]
                          : null,
                        month: date ? date.startOf('month') : current.month,
                      }))
                    }
                  />
                  <MonthDatePresets
                    month={logFilters.month}
                    value={logFilters.range}
                    onPickMonth={(month) =>
                      setLogFilters((current) => ({
                        ...current,
                        month,
                        range: [month.startOf('month'), month.endOf('month')],
                      }))
                    }
                    onPick={(range, baseMonth) =>
                      setLogFilters((current) => ({
                        ...current,
                        range,
                        month: baseMonth ?? current.month,
                      }))
                    }
                  />
                  <Button type="primary" onClick={loadLogs}>
                    查询
                  </Button>
                </div>
                <Spin spinning={logLoading}>
                  <Table<StoreCountLogItem>
                    rowKey="id"
                    dataSource={logList}
                    pagination={{
                      current: logPage,
                      pageSize: logPageSize,
                      total: logTotal,
                      showSizeChanger: true,
                      onChange: (page, pageSize) => {
                        setLogPage(page)
                        setLogPageSize(pageSize)
                      },
                    }}
                    columns={[
                      { title: '盘点单号', dataIndex: 'countNo', width: 190 },
                      { title: '日期', dataIndex: 'date', width: 110 },
                      { title: '商品', dataIndex: 'productName' },
                      { title: '规格', dataIndex: 'spec', width: 100 },
                      {
                        title: '盘点前',
                        dataIndex: 'stockBefore',
                        width: 90,
                        align: 'right',
                      },
                      {
                        title: '实盘数',
                        dataIndex: 'counted',
                        width: 90,
                        align: 'right',
                      },
                      {
                        title: '差异',
                        dataIndex: 'diff',
                        width: 90,
                        align: 'right',
                        render: (value: number) => (
                          <span
                            style={{
                              fontWeight: 600,
                              color:
                                value > 0
                                  ? 'var(--success)'
                                  : value < 0
                                    ? 'var(--danger)'
                                    : 'inherit',
                            }}
                          >
                            {diffText(value)}
                          </span>
                        ),
                      },
                      { title: '单位', dataIndex: 'unit', width: 70 },
                      { title: '操作人', dataIndex: 'operator', width: 100 },
                      {
                        title: '状态',
                        dataIndex: 'voided',
                        width: 90,
                        render: (value: boolean) =>
                          value ? <Tag color="red">已作废</Tag> : <Tag>有效</Tag>,
                      },
                      {
                        title: '来源',
                        dataIndex: 'source',
                        width: 100,
                        render: (value: string) => (
                          <Tag
                            color={
                              value === 'admin_correction'
                                ? 'orange'
                                : value === 'admin_count'
                                  ? 'green'
                                  : 'blue'
                            }
                          >
                            {value === 'admin_correction'
                              ? '管理员修正'
                              : value === 'admin_count'
                                ? '管理员盘点'
                                : '门店盘点'}
                          </Tag>
                        ),
                      },
                      { title: '备注', dataIndex: 'remark', ellipsis: true },
                      {
                        title: '时间',
                        dataIndex: 'createdAt',
                        width: 180,
                        render: (value: string | Date) =>
                          dayjs(String(value)).format('YYYY-MM-DD HH:mm'),
                      },
                      {
                        title: '操作',
                        width: 110,
                        render: (_, record) =>
                          record.isLatest ? (
                            <Button
                              type="link"
                              size="small"
                              icon={<EditOutlined />}
                              onClick={() =>
                                openCorrection(
                                  record.id,
                                  record.productName,
                                  record.counted,
                                )
                              }
                            >
                              修改实盘
                            </Button>
                          ) : null,
                      },
                    ]}
                  />
                </Spin>
              </div>
            ),
          },
        ]}
      />
      <Modal
        title="门店批量盘点"
        width={1100}
        open={batchOpen}
        onCancel={() => setBatchOpen(false)}
        footer={null}
        destroyOnClose
        maskClosable={false}
        keyboard={false}
      >
        <div className="filter-bar">
          <span style={{ fontWeight: 600 }}>
            门店：
            {stores.find((store) => store.id === stockFilters.storeId)?.name || '-'}
          </span>
          <DatePicker
            value={batchDate}
            onChange={(value) => {
              if (!value || value.isSame(batchDate, 'day')) return
              const hasInputs = Object.values(batchInputsRef.current).some(
                (input) => input !== null && input !== undefined,
              )
              const applyDate = () => {
                batchInputsRef.current = {}
                batchRequestIdRef.current = createCountRequestId()
                setBatchDate(value)
                setBatchRows((rows) =>
                  rows.map((row) => ({ ...row, countedInput: null })),
                )
                setBatchSelectedKeys([])
              }
              if (!hasInputs) {
                applyDate()
                return
              }
              Modal.confirm({
                title: '切换盘点日期？',
                content: '切换后会清空当前已录入的实盘数。',
                okText: '切换日期',
                cancelText: '取消',
                onOk: applyDate,
              })
            }}
            allowClear={false}
          />
          <Select
            style={{ width: 130 }}
            value={batchScope}
            options={[
              { value: 'all', label: '全场盘点' },
              { value: 'selected', label: '指定商品' },
            ]}
            onChange={(value) => {
              resetBatchRequestId()
              setBatchScope(value)
              if (value === 'all') setBatchSelectedKeys([])
            }}
          />
          <Checkbox
            checked={batchIncludeZero}
            onChange={(event) => {
              resetBatchRequestId()
              setBatchIncludeZero(event.target.checked)
              loadBatchRows(batchFilters, {
                includeZero: event.target.checked,
              })
            }}
          >
            包含零库存
          </Checkbox>
          <Checkbox
            checked={batchOnlyBusiness}
            onChange={(event) => {
              resetBatchRequestId()
              setBatchOnlyBusiness(event.target.checked)
              loadBatchRows(batchFilters, {
                onlyBusiness: event.target.checked,
              })
            }}
          >
            仅有业务商品
          </Checkbox>
          <Select
            allowClear
            placeholder="全部分类"
            style={{ width: 140 }}
            value={batchFilters.category || undefined}
            options={categories.map((category) => ({
              value: category.key,
              label: category.name,
            }))}
            onChange={(value) => {
              const next = {
                ...batchFilters,
                category: value || '',
                subcategory: '',
              }
              setBatchFilters(next)
              loadBatchRows(next)
            }}
          />
          <Select
            allowClear
            placeholder="全部子分类"
            style={{ width: 150 }}
            value={batchFilters.subcategory || undefined}
            options={(batchCategory?.subcategories || []).map((subcategory) => ({
              value: subcategory,
              label: subcategory,
            }))}
            onChange={(value) => {
              const next = { ...batchFilters, subcategory: value || '' }
              setBatchFilters(next)
              loadBatchRows(next)
            }}
          />
          <Input
            allowClear
            placeholder="搜索商品"
            prefix={<SearchOutlined />}
            style={{ width: 190 }}
            value={batchFilters.keyword}
            onChange={(event) => {
              const next = { ...batchFilters, keyword: event.target.value }
              setBatchFilters(next)
            }}
            onPressEnter={() => loadBatchRows(batchFilters)}
          />
          <Button onClick={() => loadBatchRows(batchFilters)}>查询</Button>
          <Button onClick={fillBatchBookStock}>按账面库存填入</Button>
          <Button icon={<ClearOutlined />} onClick={clearBatchInputs}>
            清空录入
          </Button>
        </div>
        <Spin spinning={batchLoading}>
          <Table<BatchCountRow>
            rowKey="productId"
            dataSource={batchRows}
            rowSelection={
              batchScope === 'selected'
                ? {
                    selectedRowKeys: batchSelectedKeys,
                    onChange: (keys) => {
                      resetBatchRequestId()
                      setBatchSelectedKeys(keys)
                    },
                  }
                : undefined
            }
            pagination={false}
            scroll={{ y: '52vh' }}
            columns={[
              { title: '商品', dataIndex: 'productName' },
              { title: '规格', dataIndex: 'spec', width: 110 },
              { title: '单位', dataIndex: 'unit', width: 70 },
              {
                title: '账面数',
                dataIndex: 'bookQty',
                width: 100,
                align: 'right',
              },
              {
                title: '实盘数',
                width: 140,
                align: 'right',
                render: (_, row) => (
                  <InputNumber
                    min={0}
                    precision={3}
                    value={row.countedInput}
                    placeholder="未盘点"
                    style={{ width: 110 }}
                    onChange={(value) => {
                      resetBatchRequestId()
                      setBatchRows((rows) => {
                        const countedInput =
                          value === null || value === undefined
                            ? null
                            : Number(value)
                        batchInputsRef.current = {
                          ...batchInputsRef.current,
                          [row.productId]: countedInput,
                        }
                        return rows.map((item) =>
                          item.productId === row.productId
                            ? {
                                ...item,
                                countedInput,
                              }
                            : item,
                        )
                      })
                    }}
                  />
                ),
              },
              {
                title: '差异',
                width: 90,
                align: 'right',
                render: (_, row) => {
                  if (row.countedInput === null) return '-'
                  const diff = Number(row.countedInput) - Number(row.bookQty || 0)
                  return (
                    <span
                      style={{
                        fontWeight: 600,
                        color:
                          diff > 0
                            ? 'var(--success)'
                            : diff < 0
                              ? 'var(--danger)'
                              : 'inherit',
                      }}
                    >
                      {diff > 0 ? `+${diff}` : diff}
                    </span>
                  )
                },
              },
            ]}
          />
        </Spin>
        <Input.TextArea
          rows={2}
          value={batchRemark}
          placeholder="盘点备注（选填）"
          onChange={(event) => {
            resetBatchRequestId()
            setBatchRemark(event.target.value)
          }}
          style={{ marginTop: 12 }}
        />
        <Space
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            marginTop: 16,
          }}
        >
          <Button onClick={() => setBatchOpen(false)} disabled={batchSaving}>
            取消
          </Button>
          <Button type="primary" loading={batchSaving} onClick={submitBatchCount}>
            保存盘点
          </Button>
        </Space>
      </Modal>
      <Modal
        title={`盘点单详情 · ${docDetail?.document.countNo || ''}`}
        width={1320}
        open={!!docDetail}
        onCancel={() => setDocDetail(null)}
        footer={null}
        destroyOnClose
        maskClosable={false}
        keyboard={false}
      >
        <Spin spinning={docDetailLoading}>
          {docDetail ? (
            <>
              <Descriptions bordered size="small" column={3}>
                <Descriptions.Item label="门店">
                  {docDetail.document.storeName}
                </Descriptions.Item>
                <Descriptions.Item label="日期">
                  {docDetail.document.date}
                </Descriptions.Item>
                <Descriptions.Item label="状态">
                  {docDetail.document.status === 'voided' ? (
                    <Tag color="default">已作废</Tag>
                  ) : (
                    <Tag color="green">已生效</Tag>
                  )}
                </Descriptions.Item>
                <Descriptions.Item label="盘点区间">{detailPeriod}</Descriptions.Item>
                <Descriptions.Item label="范围">
                  {docDetail.document.scopeType === 'selected' ? '指定商品' : '全场'}
                </Descriptions.Item>
                <Descriptions.Item label="商品数">
                  {docDetail.document.itemCount}
                </Descriptions.Item>
                <Descriptions.Item label="包含零库存">
                  {docDetail.document.includeZero ? '是' : '否'}
                </Descriptions.Item>
                <Descriptions.Item label="仅业务商品">
                  {docDetail.document.onlyBusiness ? '是' : '否'}
                </Descriptions.Item>
                <Descriptions.Item label="账面合计">
                  {qtyText(detailTotals.book)}
                </Descriptions.Item>
                <Descriptions.Item label="实盘合计">
                  {qtyText(detailTotals.counted)}
                </Descriptions.Item>
                <Descriptions.Item label="账面金额合计">
                  {moneyText(detailTotals.bookAmount)}
                </Descriptions.Item>
                <Descriptions.Item label="实盘金额合计">
                  <strong>{moneyText(detailTotals.countedAmount)}</strong>
                </Descriptions.Item>
                <Descriptions.Item
                  label={<span title="最近一次有效盘点的实盘金额">上期结转金额</span>}
                >
                  {moneyText(detailTotals.carryAmount)}
                </Descriptions.Item>
                <Descriptions.Item
                  label={<span title="上次盘点次日至本次盘点日期的订单行金额">本期领货金额</span>}
                >
                  {moneyText(detailTotals.orderAmount)}
                </Descriptions.Item>
                <Descriptions.Item label="差异合计">
                  <span style={{ color: diffColor(detailTotals.diff) }}>
                    {diffText(Math.round(detailTotals.diff * 1000) / 1000)}
                  </span>
                </Descriptions.Item>
                <Descriptions.Item label="盘盈数量">
                  {docDetail.document.gainQty}
                </Descriptions.Item>
                <Descriptions.Item label="盘亏数量">
                  {docDetail.document.lossQty}
                </Descriptions.Item>
                <Descriptions.Item label="盘盈金额">
                  {moneyText(docDetail.document.gainAmount)}
                </Descriptions.Item>
                <Descriptions.Item label="盘亏金额">
                  {moneyText(docDetail.document.lossAmount)}
                </Descriptions.Item>
                <Descriptions.Item label="净差异金额">
                  <span style={{ color: diffColor(docDetail.document.netAmount) }}>
                    {moneyText(docDetail.document.netAmount)}
                  </span>
                </Descriptions.Item>
                <Descriptions.Item label="操作人">
                  {docDetail.document.operator || '-'}
                </Descriptions.Item>
                <Descriptions.Item label="操作账号">
                  {docDetail.document.operatorAccount || '-'}
                </Descriptions.Item>
                <Descriptions.Item label="创建时间">
                  {docDetail.document.createdAt
                    ? dayjs(String(docDetail.document.createdAt)).format(
                        'YYYY-MM-DD HH:mm',
                      )
                    : '-'}
                </Descriptions.Item>
                <Descriptions.Item label="更新时间">
                  {docDetail.document.updatedAt
                    ? dayjs(String(docDetail.document.updatedAt)).format(
                        'YYYY-MM-DD HH:mm',
                      )
                    : '-'}
                </Descriptions.Item>
                {docDetail.document.status === 'voided' ? (
                  <Descriptions.Item label="作废时间">
                    {docDetail.document.voidedAt
                      ? dayjs(String(docDetail.document.voidedAt)).format(
                          'YYYY-MM-DD HH:mm',
                        )
                      : '-'}
                  </Descriptions.Item>
                ) : null}
                {docDetail.document.status === 'voided' ? (
                  <Descriptions.Item label="作废人">
                    {docDetail.document.voidedBy || '-'}
                  </Descriptions.Item>
                ) : null}
                <Descriptions.Item label="备注" span={3}>
                  {docDetail.document.remark || '无'}
                </Descriptions.Item>
              </Descriptions>
              <div style={{ marginTop: 8, color: '#8c8c8c', fontSize: 12 }}>
                金额口径：上期实盘金额 + 本期领货金额 - 本期实盘金额 = 本期消耗金额。
                盘盈、盘亏金额按金额正负统计。
              </div>
              <Table<StoreCountDocumentDetail['items'][number]>
                rowKey="id"
                size="small"
                dataSource={docDetail.items}
                pagination={false}
                scroll={{ x: 1490, y: '52vh' }}
                style={{ marginTop: 16 }}
                summary={() => (
                  <Table.Summary fixed>
                    <Table.Summary.Row>
                      <Table.Summary.Cell index={0} colSpan={4}>
                        合计（共 {detailItemCount} 项商品）
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={4}>
                        <div style={summaryRight}>
                          {moneyText(detailTotals.carryAmount)}
                        </div>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={5}>
                        <div style={summaryRight}>
                          {moneyText(detailTotals.orderAmount)}
                        </div>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={6}>
                        <div style={summaryRight}>-</div>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={7}>
                        <div style={summaryRight}>{qtyText(detailTotals.book)}</div>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={8}>
                        <div style={summaryRight}>
                          {moneyText(detailTotals.bookAmount)}
                        </div>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={9}>
                        <div style={summaryRight}>{qtyText(detailTotals.counted)}</div>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={10}>
                        <div style={summaryRight}>
                          {moneyText(detailTotals.countedAmount)}
                        </div>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={11}>
                        <div
                          style={{
                            ...summaryRight,
                            color: diffColor(detailTotals.diff),
                          }}
                        >
                          {diffText(Math.round(detailTotals.diff * 1000) / 1000)}
                        </div>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={12}>
                        <div
                          style={{
                            ...summaryRight,
                            color: diffColor(detailTotals.amount),
                          }}
                        >
                          {moneyText(detailTotals.amount)}
                        </div>
                      </Table.Summary.Cell>
                      <Table.Summary.Cell index={13} colSpan={3} />
                    </Table.Summary.Row>
                  </Table.Summary>
                )}
                columns={[
                  {
                    title: '序号',
                    width: 56,
                    align: 'center',
                    render: (_, item, index) => item.lineNo || index + 1,
                  },
                  { title: '商品', dataIndex: 'productName' },
                  { title: '规格', dataIndex: 'spec', width: 100 },
                  { title: '单位', dataIndex: 'unit', width: 66 },
                  {
                    title: (
                      <span title="最近一次有效盘点的实盘金额">上期结转金额</span>
                    ),
                    dataIndex: 'carryAmount',
                    width: 120,
                    align: 'right',
                    render: (value: number) => moneyText(value),
                  },
                  {
                    title: (
                      <span title="上次盘点次日至本次盘点日期的订单行金额">
                        本期领货金额
                      </span>
                    ),
                    dataIndex: 'orderAmount',
                    width: 120,
                    align: 'right',
                    render: (value: number) => moneyText(value),
                  },
                  {
                    title: '单价',
                    dataIndex: 'price',
                    width: 90,
                    align: 'right',
                    render: (value: number) => moneyText(value),
                  },
                  {
                    title: '账面数',
                    dataIndex: 'bookQty',
                    width: 80,
                    align: 'right',
                  },
                  {
                    title: '账面金额',
                    dataIndex: 'bookAmount',
                    width: 110,
                    align: 'right',
                    render: (_, item) =>
                      moneyText(
                        Number(
                          item.bookAmount !== undefined
                            ? item.bookAmount
                            : Number(item.bookQty || 0) * Number(item.price || 0),
                        ),
                      ),
                  },
                  {
                    title: '实盘数',
                    dataIndex: 'countedQty',
                    width: 80,
                    align: 'right',
                  },
                  {
                    title: '实盘金额',
                    dataIndex: 'countedAmount',
                    width: 110,
                    align: 'right',
                    render: (_, item) =>
                      moneyText(
                        Number(
                          item.countedAmount !== undefined
                            ? item.countedAmount
                            : Number(item.countedQty || 0) *
                                Number(item.price || 0),
                        ),
                      ),
                  },
                  {
                    title: '差异',
                    dataIndex: 'diff',
                    width: 80,
                    align: 'right',
                    render: (value: number) => (
                      <span style={{ color: diffColor(value) }}>{diffText(value)}</span>
                    ),
                  },
                  {
                    title: '差异金额',
                    dataIndex: 'amount',
                    width: 110,
                    align: 'right',
                    render: (value: number) => (
                      <span style={{ color: diffColor(value) }}>{moneyText(value)}</span>
                    ),
                  },
                  { title: '操作人', dataIndex: 'operator', width: 100 },
                  { title: '备注', dataIndex: 'remark', ellipsis: true },
                  {
                    title: '操作',
                    width: 100,
                    render: (_, item) =>
                      docDetail.document.status !== 'voided' && item.isLatest ? (
                        <Button
                          type="link"
                          size="small"
                          icon={<EditOutlined />}
                          onClick={() =>
                            openCorrection(
                              item.id,
                              item.productName,
                              item.countedQty,
                            )
                          }
                        >
                          修改
                        </Button>
                      ) : null,
                  },
                ]}
              />
            </>
          ) : null}
        </Spin>
      </Modal>
      <Modal
        title={`修改实盘数 · ${correction?.productName || ''}`}
        open={!!correction}
        onCancel={() => setCorrection(null)}
        footer={null}
        destroyOnClose
        maskClosable={false}
        keyboard={false}
      >
        <Form<CorrectionForm>
          form={correctionForm}
          layout="vertical"
          onFinish={submitCorrection}
        >
          <Form.Item
            name="counted"
            label="实盘数"
            rules={[{ required: true, message: '请输入实盘数' }]}
          >
            <InputNumber min={0} precision={3} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="remark" label="修正说明">
            <Input.TextArea rows={3} placeholder="选填" />
          </Form.Item>
          <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
            <Button onClick={() => setCorrection(null)}>取消</Button>
            <Button type="primary" htmlType="submit" loading={correctionSaving}>
              保存修正
            </Button>
          </Space>
        </Form>
      </Modal>
      <StoreCountVoucherPrint
        open={voucherOpen}
        data={voucherDocument}
        onClose={() => setVoucherOpen(false)}
      />
    </>
  )
}
