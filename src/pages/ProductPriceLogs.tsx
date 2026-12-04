import { useCallback, useEffect, useState } from 'react'
import { Button, DatePicker, Input, Select, Space, Spin, Table, message } from 'antd'
import { DownloadOutlined, SearchOutlined } from '@ant-design/icons'
import dayjs, { type Dayjs } from 'dayjs'
import { api } from '../api'
import PageHeader from '../components/PageHeader'
import type { CategoryItem, ProductPriceLogItem } from '../types'

const EXPORT_PAGE_SIZE = 200

interface LogFilters {
  range: [Dayjs, Dayjs] | null
  categoryKey: string
  subcategory: string
  keyword: string
  operator: string
}

function formatTime(value: string | Date | null) {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '-' : dayjs(date).format('YYYY-MM-DD HH:mm')
}

function formatMoney(value: number) {
  return Number(value || 0).toFixed(2)
}

function formatDiff(value: number) {
  const num = Number(value || 0)
  return `${num > 0 ? '+' : ''}${num.toFixed(2)}`
}

function formatRatio(value: number | null) {
  if (value === null || value === undefined) return '-'
  const num = Number(value)
  return `${num > 0 ? '+' : ''}${num.toFixed(2)}%`
}

export default function ProductPriceLogs() {
  const [list, setList] = useState<ProductPriceLogItem[]>([])
  const [categories, setCategories] = useState<CategoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [total, setTotal] = useState(0)
  const [filters, setFilters] = useState<LogFilters>({
    range: null,
    categoryKey: '',
    subcategory: '',
    keyword: '',
    operator: '',
  })

  const load = useCallback(
    async (targetPage = page, targetPageSize = pageSize) => {
      setLoading(true)
      try {
        const params = {
          page: targetPage,
          pageSize: targetPageSize,
          startDate: filters.range?.[0] ? filters.range[0].format('YYYY-MM-DD') : '',
          endDate: filters.range?.[1] ? filters.range[1].format('YYYY-MM-DD') : '',
          categoryKey: filters.categoryKey,
          subcategory: filters.subcategory,
          keyword: filters.keyword,
          operator: filters.operator,
        }
        const res = await api.productPriceLogs(params)
        setList(res.list)
        setTotal(res.total)
      } catch (err) {
        message.error(err instanceof Error ? err.message : '加载调价记录失败')
      } finally {
        setLoading(false)
      }
    },
    [filters, page, pageSize],
  )

  useEffect(() => {
    load(1, pageSize)
    setPage(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters])

  useEffect(() => {
    api
      .categoryList()
      .then((res) => setCategories(res.list || []))
      .catch(() => setCategories([]))
  }, [])

  const categoryOptions = categories.map((c) => ({ value: c.key, label: c.name }))
  const subcategoryOptions = (
    categories.find((c) => c.key === filters.categoryKey)?.subcategories || []
  ).map((s) => ({ value: s, label: s }))

  async function exportExcel() {
    setExporting(true)
    try {
      const XLSX = await import('xlsx')
      const all: ProductPriceLogItem[] = []
      let nextPage = 1
      for (;;) {
        const res = await api.productPriceLogs({
          page: nextPage,
          pageSize: EXPORT_PAGE_SIZE,
          startDate: filters.range?.[0] ? filters.range[0].format('YYYY-MM-DD') : '',
          endDate: filters.range?.[1] ? filters.range[1].format('YYYY-MM-DD') : '',
          categoryKey: filters.categoryKey,
          subcategory: filters.subcategory,
          keyword: filters.keyword,
          operator: filters.operator,
        })
        all.push(...res.list)
        if (all.length >= res.total || !res.list.length) break
        nextPage += 1
      }
      const categoryName = (key: string) =>
        categories.find((c) => c.key === key)?.name || key
      const sheet = XLSX.utils.json_to_sheet(
        all.map((item) => ({
          调价时间: formatTime(item.changedAt),
          商品名称: item.productName,
          规格: item.spec,
          分类: categoryName(item.categoryKey),
          子分类: item.subcategory,
          单位: item.unit,
          旧价: formatMoney(item.oldPrice),
          新价: formatMoney(item.newPrice),
          涨跌额: formatDiff(item.diff),
          幅度: formatRatio(item.ratio),
          操作人: item.operator || item.operatorAccount || '',
          来源: item.source || '',
        })),
      )
      sheet['!cols'] = [
        { wch: 18 },
        { wch: 24 },
        { wch: 14 },
        { wch: 10 },
        { wch: 14 },
        { wch: 8 },
        { wch: 10 },
        { wch: 10 },
        { wch: 10 },
        { wch: 10 },
        { wch: 12 },
        { wch: 10 },
      ]
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, sheet, '调价记录')
      XLSX.writeFile(workbook, `调价记录_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`)
      message.success(`已导出 ${all.length} 条调价记录`)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出调价记录失败')
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <PageHeader
        title="调价记录"
        subtitle="查看每次改价的旧价、新价、幅度和操作人，可按日期区间与分类核对。"
        extra={
          <Button
            icon={<DownloadOutlined />}
            loading={exporting}
            onClick={exportExcel}
          >
            导出 Excel
          </Button>
        }
      />
      <div className="filter-bar">
        <DatePicker.RangePicker
          placeholder={['开始日期', '结束日期']}
          value={filters.range}
          onChange={(value) =>
            setFilters((f) => ({ ...f, range: value as [Dayjs, Dayjs] | null }))
          }
        />
        <Select
          allowClear
          placeholder="全部分类"
          style={{ width: 150 }}
          value={filters.categoryKey || undefined}
          options={categoryOptions}
          onChange={(value) =>
            setFilters((f) => ({
              ...f,
              categoryKey: value || '',
              subcategory: '',
            }))
          }
        />
        <Select
          allowClear
          placeholder="全部子分类"
          style={{ width: 160 }}
          value={filters.subcategory || undefined}
          disabled={!filters.categoryKey}
          options={subcategoryOptions}
          onChange={(value) => setFilters((f) => ({ ...f, subcategory: value || '' }))}
        />
        <Input
          allowClear
          placeholder="搜索商品名称或规格"
          prefix={<SearchOutlined />}
          style={{ width: 220 }}
          value={filters.keyword}
          onChange={(e) => setFilters((f) => ({ ...f, keyword: e.target.value }))}
          onPressEnter={() => load(1, pageSize)}
        />
        <Input
          allowClear
          placeholder="操作人"
          style={{ width: 140 }}
          value={filters.operator}
          onChange={(e) => setFilters((f) => ({ ...f, operator: e.target.value }))}
          onPressEnter={() => load(1, pageSize)}
        />
        <Space>
          <Button type="primary" onClick={() => load(1, pageSize)}>
            查询
          </Button>
          <Button
            onClick={() => {
              setFilters({
                range: null,
                categoryKey: '',
                subcategory: '',
                keyword: '',
                operator: '',
              })
            }}
          >
            重置
          </Button>
        </Space>
      </div>
      <div className="panel-card">
        <Spin spinning={loading}>
          <Table<ProductPriceLogItem>
            rowKey="id"
            dataSource={list}
            pagination={{
              current: page,
              pageSize,
              total,
              showSizeChanger: true,
              onChange: (p, s) => {
                setPage(p)
                setPageSize(s)
                load(p, s)
              },
            }}
            columns={[
              {
                title: '调价时间',
                dataIndex: 'changedAt',
                width: 150,
                render: (v: string | Date | null) => formatTime(v),
              },
              { title: '商品名称', dataIndex: 'productName', ellipsis: true },
              { title: '规格', dataIndex: 'spec', width: 130, ellipsis: true },
              {
                title: '分类',
                dataIndex: 'categoryKey',
                width: 110,
                render: (v: string) =>
                  categories.find((c) => c.key === v)?.name || v || '-',
              },
              { title: '单位', dataIndex: 'unit', width: 70 },
              {
                title: '旧价',
                dataIndex: 'oldPrice',
                width: 90,
                align: 'right',
                render: (v: number) => formatMoney(v),
              },
              {
                title: '新价',
                dataIndex: 'newPrice',
                width: 90,
                align: 'right',
                render: (v: number) => formatMoney(v),
              },
              {
                title: '涨跌额',
                dataIndex: 'diff',
                width: 100,
                align: 'right',
                render: (v: number) => (
                  <span
                    style={{
                      fontWeight: 600,
                      color: v > 0 ? 'var(--danger)' : v < 0 ? 'var(--success)' : 'inherit',
                    }}
                  >
                    {formatDiff(v)}
                  </span>
                ),
              },
              {
                title: '幅度',
                dataIndex: 'ratio',
                width: 90,
                align: 'right',
                render: (v: number | null) => formatRatio(v),
              },
              { title: '操作人', dataIndex: 'operator', width: 120, ellipsis: true },
              { title: '来源', dataIndex: 'source', width: 100 },
            ]}
          />
        </Spin>
      </div>
    </>
  )
}
