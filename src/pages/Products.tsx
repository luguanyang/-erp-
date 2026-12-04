import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Avatar,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tag,
  Tooltip,
  message,
} from 'antd'
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  DownloadOutlined,
  HistoryOutlined,
  PlusOutlined,
  SearchOutlined,
  SortAscendingOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { api } from '../api'
import { useNavigate } from 'react-router-dom'
import PageHeader from '../components/PageHeader'
import { PRINT_GROUPS } from '../printGroups'
import type {
  CategoryItem,
  ProductDuplicateCheckResult,
  ProductItem,
  WarehouseItem,
} from '../types'

interface ProductForm {
  name: string
  categoryKey: string
  subcategory?: string
  spec?: string
  price: number
  costMultiplier: number
  storageWarehouseId?: string
  printGroupIds?: string[]
  unit: string
  emoji?: string
  color?: string
  image?: string
  outOfStock: boolean
  status: 'active' | 'disabled'
}

interface ProductFilter {
  keyword: string
  category: string
  subcategory: string
  status: string
  priceFilter: string
  printGroupFilter: string
  /** 只看重名商品：'duplicate' 时启用。 */
  duplicateName: string
}

export default function Products() {
  const navigate = useNavigate()
  const [form] = Form.useForm<ProductForm>()
  const watchedCategoryKey = Form.useWatch('categoryKey', form)
  const [list, setList] = useState<ProductItem[]>([])
  const [categories, setCategories] = useState<CategoryItem[]>([])
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([])
  const [loading, setLoading] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editing, setEditing] = useState<ProductItem | null>(null)
  const [saving, setSaving] = useState(false)
  const [exportingProducts, setExportingProducts] = useState(false)
  const [duplicateResult, setDuplicateResult] =
    useState<ProductDuplicateCheckResult | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [total, setTotal] = useState(0)
  const [filters, setFilters] = useState<ProductFilter>({
    keyword: '',
    category: '',
    subcategory: '',
    status: '',
    priceFilter: '',
    printGroupFilter: '',
    duplicateName: '',
  })
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null)
  const editingPriceIdRef = useRef<string | null>(null)
  const [priceDraft, setPriceDraft] = useState<number | null>(null)
  const priceDraftRef = useRef<number | null>(null)
  const [savingPriceId, setSavingPriceId] = useState<string | null>(null)
  const savingPriceIdsRef = useRef<Set<string>>(new Set())
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [sortModalOpen, setSortModalOpen] = useState(false)
  const [sortLoading, setSortLoading] = useState(false)
  const [sortSaving, setSortSaving] = useState(false)
  const [sortList, setSortList] = useState<ProductItem[]>([])
  const priceInputRefs = useRef<
    Record<string, { focus: () => void; select: () => void } | null>
  >({})
  const skipPriceBlurIdRef = useRef<string | null>(null)
  const previousEditingPriceIdRef = useRef<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    editingPriceIdRef.current = null
    priceDraftRef.current = null
    setEditingPriceId(null)
    setPriceDraft(null)
    try {
      const res = await api.productList({
        page,
        pageSize,
        keyword: filters.keyword,
        category: filters.category,
        subcategory: filters.subcategory,
        status: filters.status,
        priceFilter: filters.priceFilter,
        printGroupFilter: filters.printGroupFilter,
        duplicateName: filters.duplicateName,
      })
      setList(res.list)
      setTotal(res.total)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载商品失败')
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, filters])

  useEffect(() => {
    api
      .categoryList()
      .then((res) => setCategories(res.list))
      .catch((err) => message.error(err instanceof Error ? err.message : '加载分类失败'))
  }, [])

  useEffect(() => {
    api
      .warehouseList()
      .then((res) => setWarehouses(res.list))
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    setPage(1)
  }, [filters])

  useEffect(() => {
    const previousId = previousEditingPriceIdRef.current
    if (
      previousId &&
      previousId !== editingPriceId &&
      skipPriceBlurIdRef.current === previousId
    ) {
      skipPriceBlurIdRef.current = null
    }
    previousEditingPriceIdRef.current = editingPriceId
    if (!editingPriceId || savingPriceId === editingPriceId) return
    const input = priceInputRefs.current[editingPriceId]
    input?.focus()
    input?.select()
  }, [editingPriceId, savingPriceId])

  const currentCategory = categories.find((c) => c.key === filters.category)
  const categoryOptions = categories.map((category) => {
    const noSubcategories = !(category.subcategories || []).length
    return {
      value: category.key,
      label: `${category.name}${!editing && noSubcategories ? '（未配置子分类）' : ''}`,
      disabled: !editing && noSubcategories,
    }
  })
  const duplicateMatch = duplicateResult?.duplicate ? duplicateResult.match : null
  const duplicateFeedback = duplicateMatch
    ? `已存在${duplicateResult && duplicateResult.total > 1 ? `${duplicateResult.total}条` : ''}同名同单位商品：${duplicateMatch.categoryName || '未分类'} / ${duplicateMatch.spec || '无规格'} / ${duplicateMatch.unit} / ${duplicateMatch.status === 'active' ? '已上线' : '未上线'}`
    : undefined

  function beginPriceEdit(record: ProductItem) {
    const price = Number(record.price || 0)
    editingPriceIdRef.current = record.id
    priceDraftRef.current = price
    setEditingPriceId(record.id)
    setPriceDraft(price)
  }

  function stopPriceEdit(id: string) {
    if (editingPriceIdRef.current !== id) return
    editingPriceIdRef.current = null
    priceDraftRef.current = null
    setEditingPriceId(null)
    setPriceDraft(null)
  }

  function moveToNextPrice(record: ProductItem) {
    const index = list.findIndex((item) => item.id === record.id)
    const nextRecord = index >= 0 ? list[index + 1] : null
    if (nextRecord) beginPriceEdit(nextRecord)
  }

  async function commitPrice(record: ProductItem, moveNext = false) {
    if (
      editingPriceIdRef.current !== record.id ||
      savingPriceIdsRef.current.has(record.id)
    ) {
      return false
    }
    const rawPrice = priceDraftRef.current
    const nextPrice =
      rawPrice === null || rawPrice === undefined
        ? null
        : Math.round(Number(rawPrice) * 100) / 100
    if (nextPrice === null || !Number.isFinite(nextPrice) || nextPrice < 0) {
      skipPriceBlurIdRef.current = null
      message.warning('请输入有效的非负单价')
      requestAnimationFrame(() => priceInputRefs.current[record.id]?.focus())
      return false
    }
    const currentPrice = Math.round(Number(record.price || 0) * 100) / 100
    if (nextPrice === currentPrice) {
      stopPriceEdit(record.id)
      if (moveNext) moveToNextPrice(record)
      return true
    }

    savingPriceIdsRef.current.add(record.id)
    setSavingPriceId(record.id)
    try {
      await api.productUpdate({ id: record.id, price: nextPrice, source: 'admin_ui' })
      setList((current) =>
        current.map((item) =>
          item.id === record.id ? { ...item, price: nextPrice } : item,
        ),
      )
      stopPriceEdit(record.id)
      if (moveNext) moveToNextPrice(record)
      return true
    } catch (err) {
      editingPriceIdRef.current = record.id
      priceDraftRef.current = nextPrice
      setEditingPriceId(record.id)
      setPriceDraft(nextPrice)
      skipPriceBlurIdRef.current = null
      message.error(err instanceof Error ? err.message : '单价保存失败')
      requestAnimationFrame(() => {
        const input = priceInputRefs.current[record.id]
        input?.focus()
        input?.select()
      })
      return false
    } finally {
      savingPriceIdsRef.current.delete(record.id)
      setSavingPriceId((current) => (current === record.id ? null : current))
    }
  }

  function openCreate() {
    setEditing(null)
    setDuplicateResult(null)
    form.resetFields()
    const createCategory =
      categories.find(
        (category) =>
          category.key === filters.category && (category.subcategories || []).length > 0,
      ) || categories.find((category) => (category.subcategories || []).length > 0)
    form.setFieldsValue({
      categoryKey: createCategory?.key,
      unit: '斤',
      price: 0,
      costMultiplier: 1,
      printGroupIds: [],
      outOfStock: false,
      status: 'active',
    })
    setDrawerOpen(true)
  }

  function openEdit(record: ProductItem) {
    setEditing(record)
    setDuplicateResult(null)
    form.setFieldsValue({
      name: record.name,
      categoryKey: record.categoryKey,
      subcategory: record.subcategory,
      spec: record.spec,
      price: record.price,
      costMultiplier: record.costMultiplier || 1,
      storageWarehouseId: record.storageWarehouseId || undefined,
      printGroupIds: record.printGroupIds || [],
      unit: record.unit,
      emoji: record.emoji,
      color: record.color,
      image: record.image,
      outOfStock: record.outOfStock,
      status: record.status,
    })
    setDrawerOpen(true)
  }

  async function openSortModal() {
    const categoryKey = filters.category
    if (!categoryKey) {
      message.warning('请先选择具体分类')
      return
    }
    setSortModalOpen(true)
    setSortLoading(true)
    try {
      const all: ProductItem[] = []
      let currentPage = 1
      while (true) {
        const res = await api.productList({
          category: categoryKey,
          page: currentPage,
          pageSize: 200,
        })
        all.push(...res.list)
        if (!res.list.length || all.length >= res.total) break
        currentPage += 1
      }
      all.sort((a, b) => Number(a.sort || 0) - Number(b.sort || 0))
      setSortList(all)
    } catch (err) {
      setSortModalOpen(false)
      message.error(err instanceof Error ? err.message : '加载商品排序失败')
    } finally {
      setSortLoading(false)
    }
  }

  function moveSortItem(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= sortList.length) return
    const next = [...sortList]
    ;[next[index], next[target]] = [next[target], next[index]]
    setSortList(next)
  }

  async function saveSort() {
    if (!filters.category || !sortList.length) return
    setSortSaving(true)
    try {
      await api.productReorder({
        categoryKey: filters.category,
        ids: sortList.map((item) => item.id),
      })
      message.success('小程序商品顺序已保存')
      setSortModalOpen(false)
      await load()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存商品排序失败')
    } finally {
      setSortSaving(false)
    }
  }

  async function exportProducts() {
    if (exportingProducts) return
    setExportingProducts(true)
    try {
      const all: ProductItem[] = []
      let currentPage = 1
      while (currentPage <= 100) {
        const res = await api.productList({
          page: currentPage,
          pageSize: 200,
          keyword: filters.keyword,
          category: filters.category,
          subcategory: filters.subcategory,
          status: filters.status,
          priceFilter: filters.priceFilter,
          printGroupFilter: filters.printGroupFilter,
          duplicateName: filters.duplicateName,
        })
        all.push(...res.list)
        if (!res.list.length || all.length >= res.total) break
        currentPage += 1
      }
      if (!all.length) {
        message.warning('当前筛选条件下没有可导出的商品')
        return
      }
      const categoryName =
        categories.find((item) => item.key === filters.category)?.name || filters.category
      const filterParts = [
        filters.keyword ? `关键字：${filters.keyword}` : '',
        categoryName ? `分类：${categoryName}` : '',
        filters.subcategory ? `子分类：${filters.subcategory}` : '',
        filters.status
          ? `状态：${filters.status === 'active' ? '已上线' : '未上线'}`
          : '',
        filters.priceFilter === 'zero' ? '仅0元商品' : '',
        filters.printGroupFilter === 'unassigned' ? '未设置出单分组' : '',
        filters.duplicateName === 'duplicate' ? '只看重名商品' : '',
      ].filter(Boolean)
      const rows: Array<Array<string | number>> = [
        ['商品数据导出'],
        ['导出时间', dayjs().format('YYYY-MM-DD HH:mm:ss')],
        ['筛选条件', filterParts.length ? filterParts.join('；') : '全部商品'],
        ['商品数量', all.length],
        [],
        [
          '商品名称',
          '分类',
          '子分类',
          '规格',
          '单位',
          '售价',
          '库存',
          '最低库存',
          '低库存',
          '暂存仓库',
          '出单分组',
          '缺货/不可订',
          '状态',
          '排序',
          '表情占位',
          '背景色',
          '图片地址',
          '商品ID',
        ],
      ]
      all.forEach((item) => {
        rows.push([
          item.name,
          item.categoryName || item.categoryKey,
          item.subcategory || '',
          item.spec || '',
          item.unit || '',
          Number(item.price || 0),
          Number(item.stock || 0),
          Number(item.minStock || 0),
          item.low ? '是' : '否',
          item.storageWarehouseName || '未设置',
          item.printGroupNames?.join('、') || '未设置',
          item.outOfStock ? '是' : '否',
          item.status === 'active' ? '已上线' : '未上线',
          Number(item.sort || 0),
          item.emoji || '',
          item.color || '',
          item.image || '',
          item.id,
        ])
      })
      const XLSX = await import('xlsx')
      const sheet = XLSX.utils.aoa_to_sheet(rows)
      sheet['!cols'] = [
        { wch: 24 },
        { wch: 12 },
        { wch: 18 },
        { wch: 16 },
        { wch: 8 },
        { wch: 12 },
        { wch: 12 },
        { wch: 12 },
        { wch: 10 },
        { wch: 18 },
        { wch: 18 },
        { wch: 14 },
        { wch: 10 },
        { wch: 10 },
        { wch: 12 },
        { wch: 14 },
        { wch: 36 },
        { wch: 36 },
      ]
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, sheet, '商品数据')
      XLSX.writeFile(workbook, `商品数据_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`)
      message.success(`已导出 ${all.length} 个商品`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出商品失败')
    } finally {
      setExportingProducts(false)
    }
  }

  async function handleFinish(values: ProductForm) {
    setSaving(true)
    let duplicateChecked = false
    try {
      const duplicate = await api.productCheckDuplicate({
        name: String(values.name || '').trim(),
        unit: String(values.unit || '件'),
        excludeId: editing?.id,
      })
      duplicateChecked = true
      if (duplicate.duplicate) {
        setDuplicateResult(duplicate)
        message.error('存在同名同单位商品，请修改商品名称或单位')
        return
      }
      setDuplicateResult(null)
      if (editing) {
        await api.productUpdate({ id: editing.id, ...values, source: 'admin_ui' })
        message.success('商品已更新')
      } else {
        await api.productCreate(values)
        message.success('商品已创建')
      }
      setDrawerOpen(false)
      await load()
    } catch (err) {
      message.error(
        err instanceof Error
          ? err.message
          : duplicateChecked
            ? '保存失败'
            : '重名校验失败，商品未保存',
      )
    } finally {
      setSaving(false)
    }
  }

  function confirmDelete(record: ProductItem) {
    Modal.confirm({
      title: `删除商品「${record.name}」`,
      content: '彻底删除后，后台和小程序都不再展示该商品，关联库存与购物车引用会一并清理；历史订单记录保留。',
      okText: '确认删除',
      cancelText: '取消',
      onOk: async () => {
        try {
          await api.productDelete(record.id)
          message.success('商品已彻底删除')
          await load()
        } catch (err) {
          message.error(err instanceof Error ? err.message : '删除失败')
        }
      },
    })
  }

  function confirmMergeSelected() {
    if (selectedIds.length < 2) return
    Modal.confirm({
      title: `合并选中的 ${selectedIds.length} 个商品`,
      content:
        '只能合并“名称相同且单位相同”的商品。合并会保留「有最近盘点 / 最新创建」的那条，其余置为停用，并把订单、盘点、库存、成本批次、购物车引用全部迁移到保留商品（金额和数量不变）。',
      okText: '确认合并',
      cancelText: '取消',
      onOk: async () => {
        try {
          const res = await api.productMerge(selectedIds)
          message.success(`已合并 ${res.mergedCount} 个商品，保留「${res.survivorName}」`)
          setSelectedIds([])
          await load()
        } catch (err) {
          message.error(err instanceof Error ? err.message : '合并失败')
        }
      },
    })
  }

  function confirmDeleteSelected() {
    if (!selectedIds.length) return
    Modal.confirm({
      title: `删除选中的 ${selectedIds.length} 个商品`,
      content:
        '彻底删除后后台和小程序都不再展示这些商品，关联库存、成本批次与购物车引用会一并清理；历史订单/盘点记录保留，下单统计会归到「已删除商品」。',
      okText: '确认删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const res = await api.productDeleteMany(selectedIds)
          message.success(`已删除 ${res.deleted} 个商品`)
          setSelectedIds([])
          await load()
        } catch (err) {
          message.error(err instanceof Error ? err.message : '删除失败')
        }
      },
    })
  }

  async function toggleStatus(record: ProductItem) {
    const nextStatus = record.status === 'active' ? 'disabled' : 'active'
    try {
      await api.productUpdate({ id: record.id, status: nextStatus })
      message.success(nextStatus === 'active' ? '商品已上线' : '商品已下线')
      await load()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '操作失败')
    }
  }

  function handleCategoryChange(value: string) {
    const next = categories.find((c) => c.key === value)
    if (next && !next.subcategories.includes(form.getFieldValue('subcategory') || '')) {
      form.setFieldValue('subcategory', '')
    }
  }

  return (
    <>
      <PageHeader
        title="商品管理"
        subtitle="维护商品规格、价格、分类和上线状态，只有已上线商品会在小程序展示。"
        extra={
          <Space>
            <Button
              icon={<DownloadOutlined />}
              loading={exportingProducts}
              onClick={exportProducts}
            >
              导出 Excel
            </Button>
            <Button icon={<HistoryOutlined />} onClick={() => navigate('/product-price-logs')}>
              调价记录
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              新建商品
            </Button>
          </Space>
        }
      />
      <div className="filter-bar">
        <Input
          allowClear
          placeholder="搜索商品名称或规格"
          prefix={<SearchOutlined />}
          style={{ width: 220 }}
          value={filters.keyword}
          onChange={(e) => setFilters((f) => ({ ...f, keyword: e.target.value }))}
        />
        <Select
          allowClear
          placeholder="全部分类"
          style={{ width: 150 }}
          value={filters.category || undefined}
          options={categories.map((c) => ({ value: c.key, label: c.name }))}
          onChange={(value) =>
            setFilters((f) => ({ ...f, category: value || '', subcategory: '' }))
          }
        />
        <Select
          allowClear
          placeholder="全部子分类"
          style={{ width: 160 }}
          value={filters.subcategory || undefined}
          options={(currentCategory?.subcategories || []).map((s) => ({ value: s, label: s }))}
          onChange={(value) => setFilters((f) => ({ ...f, subcategory: value || '' }))}
        />
        <Select
          allowClear
          placeholder="全部状态"
          style={{ width: 130 }}
          value={filters.status || undefined}
          options={[
            { value: 'active', label: '已上线' },
            { value: 'disabled', label: '未上线' },
          ]}
          onChange={(value) => setFilters((f) => ({ ...f, status: value || '' }))}
        />
        <Select
          allowClear
          mode="multiple"
          placeholder="特殊筛选"
          style={{ width: 250 }}
          value={[
            filters.priceFilter,
            filters.printGroupFilter,
            filters.duplicateName,
          ].filter(Boolean)}
          options={[
            { value: 'zero', label: '仅0元商品' },
            { value: 'unassigned', label: '未设置出单分组' },
            { value: 'duplicate', label: '只看重名商品' },
          ]}
          onChange={(values: string[]) =>
            setFilters((f) => ({
              ...f,
              priceFilter: values.includes('zero') ? 'zero' : '',
              printGroupFilter: values.includes('unassigned') ? 'unassigned' : '',
              duplicateName: values.includes('duplicate') ? 'duplicate' : '',
            }))
          }
        />
        <Button type="primary" onClick={load}>
          查询
        </Button>
        {selectedIds.length ? (
          <>
            <span style={{ color: '#6b7280' }}>已选 {selectedIds.length} 项</span>
            <Button onClick={confirmMergeSelected} disabled={selectedIds.length < 2}>
              合并选中
            </Button>
            <Button danger onClick={confirmDeleteSelected}>
              删除选中
            </Button>
            <Button type="link" onClick={() => setSelectedIds([])}>
              取消选择
            </Button>
          </>
        ) : null}
        <Tooltip
          title={
            filters.category ? '按整个分类维护小程序显示顺序' : '请先选择具体分类'
          }
        >
          <Button
            icon={<SortAscendingOutlined />}
            disabled={!filters.category}
            onClick={openSortModal}
          >
            调整小程序顺序
          </Button>
        </Tooltip>
      </div>
      <div className="panel-card">
        <Spin spinning={loading}>
          <Table<ProductItem>
            rowKey="id"
            dataSource={list}
            rowSelection={{
              selectedRowKeys: selectedIds,
              preserveSelectedRowKeys: true,
              onChange: (keys) => setSelectedIds(keys.map(String)),
            }}
            pagination={{
              current: page,
              pageSize,
              total,
              showSizeChanger: true,
              onChange: (p, s) => {
                setPage(p)
                setPageSize(s)
              },
            }}
            columns={[
              {
                title: '商品',
                dataIndex: 'name',
                render: (name: string, record) => (
                  <Space>
                    <Avatar
                      size={34}
                      shape="square"
                      style={{ background: record.color || '#F5EFE7', color: '#5b4636' }}
                    >
                      {name.slice(0, 1)}
                    </Avatar>
                    <Space direction="vertical" size={0}>
                      <span>{name}</span>
                      <span style={{ color: '#9ca3af', fontSize: 12 }}>{record.spec}</span>
                    </Space>
                  </Space>
                ),
              },
              { title: '分类', dataIndex: 'categoryName', width: 100 },
              { title: '子分类', dataIndex: 'subcategory', width: 120 },
              {
                title: (
                  <span>
                    单价{' '}
                    <span style={{ color: '#9ca3af', fontSize: 11, fontWeight: 400 }}>
                      点击可改
                    </span>
                  </span>
                ),
                dataIndex: 'price',
                width: 170,
                align: 'right',
                render: (value: number, record) => (
                  <Space size={6}>
                    {editingPriceId === record.id ? (
                      <>
                        <InputNumber
                          ref={(node) => {
                            priceInputRefs.current[record.id] = node
                          }}
                          min={0}
                          precision={2}
                          step={0.1}
                          controls={false}
                          disabled={savingPriceId === record.id}
                          value={priceDraft}
                          onChange={(nextValue) => {
                            const next =
                              nextValue === null || nextValue === undefined
                                ? null
                                : Number(nextValue)
                            priceDraftRef.current = next
                            setPriceDraft(next)
                          }}
                          onFocus={(event) => event.currentTarget.select()}
                          onPressEnter={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            skipPriceBlurIdRef.current = record.id
                            void commitPrice(record, true)
                          }}
                          onKeyDown={(event) => {
                            if (event.key !== 'Escape') return
                            event.preventDefault()
                            event.stopPropagation()
                            skipPriceBlurIdRef.current = record.id
                            stopPriceEdit(record.id)
                          }}
                          onBlur={() => {
                            if (skipPriceBlurIdRef.current === record.id) {
                              skipPriceBlurIdRef.current = null
                              return
                            }
                            void commitPrice(record)
                          }}
                          style={{ width: 110 }}
                          aria-label={`修改${record.name}的单价`}
                        />
                        {savingPriceId === record.id ? <Spin size="small" /> : null}
                      </>
                    ) : (
                      <span
                        role="button"
                        tabIndex={0}
                        title="点击即可修改"
                        style={{ cursor: 'pointer' }}
                        onClick={() => beginPriceEdit(record)}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter' && event.key !== ' ') return
                          event.preventDefault()
                          beginPriceEdit(record)
                        }}
                      >
                        ¥{Number(value || 0).toFixed(2)}
                      </span>
                    )}
                  </Space>
                ),
              },
              {
                title: '库存',
                dataIndex: 'stock',
                width: 120,
                render: (value: number, record) => (
                  <span>
                    {value}
                    <span style={{ color: '#9ca3af' }}> / {record.minStock}{record.unit}</span>
                    {record.low ? <Tag color="red" style={{ marginLeft: 6 }}>低</Tag> : null}
                  </span>
                ),
              },
              {
                title: '暂存仓库',
                dataIndex: 'storageWarehouseName',
                width: 130,
                render: (value: string) =>
                  value ? <Tag color="blue">{value}</Tag> : <span style={{ color: '#9ca3af' }}>未设置</span>,
              },
              {
                title: '出单分组',
                dataIndex: 'printGroupIds',
                width: 150,
                render: (_: unknown, record: ProductItem) =>
                  record.printGroupIds?.length ? (
                    <Space size={4}>
                      {record.printGroupIds.map((id) => {
                        const group = PRINT_GROUPS.find((g) => g.value === id)
                        return group ? (
                          <Tag key={id} color={group.color}>
                            {group.label}
                          </Tag>
                        ) : null
                      })}
                    </Space>
                  ) : (
                    <span style={{ color: '#9ca3af' }}>未设置</span>
                  ),
              },
              {
                title: '状态',
                dataIndex: 'status',
                width: 90,
                render: (status: string) => (
                  <Tag color={status === 'active' ? 'green' : 'default'}>
                    {status === 'active' ? '已上线' : '未上线'}
                  </Tag>
                ),
              },
              {
                title: '操作',
                width: 220,
                render: (_, record) => (
                  <Space>
                    <Button type="link" size="small" onClick={() => openEdit(record)}>
                      编辑
                    </Button>
                    <Button
                      type="link"
                      size="small"
                      onClick={() => toggleStatus(record)}
                    >
                      {record.status === 'active' ? '下线' : '上线'}
                    </Button>
                    <Button
                      type="link"
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => confirmDelete(record)}
                    >
                      删除
                    </Button>
                  </Space>
                ),
              },
            ]}
          />
        </Spin>
      </div>
      <Modal
        title={`调整${categories.find((c) => c.key === filters.category)?.name || ''}小程序顺序`}
        width={760}
        open={sortModalOpen}
        onCancel={() => {
          if (!sortSaving) setSortModalOpen(false)
        }}
        maskClosable={false}
        keyboard={!sortSaving}
        footer={[
          <Button
            key="cancel"
            disabled={sortSaving}
            onClick={() => setSortModalOpen(false)}
          >
            取消
          </Button>,
          <Button
            key="save"
            type="primary"
            loading={sortSaving}
            disabled={sortLoading || !sortList.length}
            onClick={saveSort}
          >
            保存排序
          </Button>,
        ]}
      >
        <div style={{ color: '#8c8c8c', marginBottom: 12 }}>
          按整个分类统一排序。上移、下移后点击“保存排序”，小程序会按此顺序展示。
        </div>
        <Spin spinning={sortLoading}>
          <Table<ProductItem>
            rowKey="id"
            size="small"
            dataSource={sortList}
            pagination={false}
            scroll={{ y: 460 }}
            locale={{ emptyText: '该分类暂无商品' }}
            columns={[
              {
                title: '序号',
                width: 64,
                align: 'center',
                render: (_, __, index) => index + 1,
              },
              {
                title: '商品',
                dataIndex: 'name',
                render: (name: string, record) => (
                  <Space direction="vertical" size={0}>
                    <span>{name}</span>
                    <span style={{ color: '#9ca3af', fontSize: 12 }}>
                      {record.spec || '未填写规格'}
                    </span>
                  </Space>
                ),
              },
              {
                title: '子分类',
                dataIndex: 'subcategory',
                width: 130,
                render: (value: string) => value || '-',
              },
              {
                title: '状态',
                dataIndex: 'status',
                width: 90,
                render: (status: string, record) => (
                  <Space direction="vertical" size={2}>
                    <Tag color={status === 'active' ? 'green' : 'default'}>
                      {status === 'active' ? '已上线' : '未上线'}
                    </Tag>
                    {record.outOfStock ? <Tag color="orange">缺货</Tag> : null}
                  </Space>
                ),
              },
              {
                title: '排序',
                width: 110,
                align: 'center',
                render: (_, __, index) => (
                  <Space size={4}>
                    <Button
                      size="small"
                      type="text"
                      aria-label="上移"
                      icon={<ArrowUpOutlined />}
                      disabled={index === 0}
                      onClick={() => moveSortItem(index, -1)}
                    />
                    <Button
                      size="small"
                      type="text"
                      aria-label="下移"
                      icon={<ArrowDownOutlined />}
                      disabled={index === sortList.length - 1}
                      onClick={() => moveSortItem(index, 1)}
                    />
                  </Space>
                ),
              },
            ]}
          />
        </Spin>
      </Modal>
      <Modal
        title={editing ? '编辑商品' : '新建商品'}
        width={520}
        open={drawerOpen}
        onCancel={() => setDrawerOpen(false)}
        footer={null}
        maskClosable={false}
        keyboard={false}
        destroyOnClose
      >
        <Form<ProductForm>
          form={form}
          layout="vertical"
          onFinish={handleFinish}
          onValuesChange={(changed) => {
            if ('categoryKey' in changed) handleCategoryChange(changed.categoryKey)
            if ('name' in changed || 'unit' in changed) setDuplicateResult(null)
          }}
        >
          <Form.Item
            name="name"
            label="商品名称"
            rules={[{ required: true, message: '请输入商品名称' }]}
            validateStatus={duplicateMatch ? 'error' : undefined}
            help={duplicateFeedback}
          >
            <Input placeholder="请输入商品名称" />
          </Form.Item>
          <Form.Item name="categoryKey" label="分类" rules={[{ required: true }]}>
            <Select options={categoryOptions} />
          </Form.Item>
          <Form.Item
            name="subcategory"
            label="子分类"
            rules={editing ? [] : [{ required: true, message: '请选择商品子分类' }]}
          >
            <Select
              allowClear
              options={(
                categories.find((c) => c.key === watchedCategoryKey)?.subcategories || []
              ).map((s) => ({ value: s, label: s }))}
            />
          </Form.Item>
          <Form.Item name="spec" label="规格">
            <Input placeholder="如 1 斤" />
          </Form.Item>
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item name="price" label="参考单价" rules={[{ required: true }]} style={{ flex: 1 }}>
              <InputNumber min={0} precision={2} style={{ width: '100%' }} prefix="¥" />
            </Form.Item>
            <Form.Item name="unit" label="单位" style={{ flex: 1 }}>
              <Select
                showSearch
                optionFilterProp="label"
                options={[
                  { value: '斤', label: '斤' },
                  { value: '件', label: '件' },
                  { value: '盒', label: '盒' },
                  { value: '桶', label: '桶' },
                  { value: '瓶', label: '瓶' },
                  { value: '扎', label: '扎' },
                  { value: '包', label: '包' },
                  { value: '袋', label: '袋' },
                  { value: '只', label: '只' },
                  { value: '本', label: '本' },
                  { value: '个', label: '个' },
                  { value: '张', label: '张' },
                  { value: '款', label: '款' },
                  { value: '块', label: '块' },
                  { value: '份', label: '份' },
                  { value: '双', label: '双' },
                  { value: '套', label: '套' },
                  { value: '批', label: '批' },
                  { value: '碗', label: '碗' },
                  { value: '台', label: '台' },
                  { value: '罐', label: '罐' },
                  { value: '条', label: '条' },
                ]}
              />
            </Form.Item>
          </Space>
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item name="emoji" label="表情占位" style={{ flex: 1 }}>
              <Input placeholder="可留空" />
            </Form.Item>
            <Form.Item name="color" label="背景色" style={{ flex: 1 }}>
              <Input placeholder="#F5EFE7" />
            </Form.Item>
          </Space>
          <Form.Item name="image" label="图片地址">
            <Input placeholder="https://..." />
          </Form.Item>
          <Form.Item name="storageWarehouseId" label="暂存仓库">
            <Select
              allowClear
              placeholder="仅用于打印提示，不参与库存"
              options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
            />
          </Form.Item>
          <Form.Item
            name="printGroupIds"
            label="出单分组"
            rules={
              editing
                ? []
                : [
                    {
                      validator: (_: unknown, value: unknown) =>
                        Array.isArray(value) && value.length
                          ? Promise.resolve()
                          : Promise.reject(new Error('请选择至少一个出单分组')),
                    },
                  ]
            }
          >
            <Select
              mode="multiple"
              allowClear
              placeholder={
                editing ? '可选，打印时只发送到对应分组打印机' : '请选择至少一个出单分组'
              }
              options={PRINT_GROUPS.map((g) => ({ value: g.value, label: g.label }))}
            />
          </Form.Item>
          <Form.Item name="outOfStock" label="缺货/不可订" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="status" label="状态">
            <Select
              options={[
                { value: 'active', label: '上线' },
                { value: 'disabled', label: '下线' },
              ]}
            />
          </Form.Item>
          <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={() => setDrawerOpen(false)}>取消</Button>
            <Button
              type="primary"
              htmlType="submit"
              loading={saving}
            >
              保存
            </Button>
          </Space>
        </Form>
      </Modal>
    </>
  )
}
