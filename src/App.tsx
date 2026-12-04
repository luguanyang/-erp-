import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { createHashRouter, Navigate, RouterProvider } from 'react-router-dom'
import { ConfigProvider } from 'antd'
import zhCNImport from 'antd/locale/zh_CN'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
import { AuthProvider, useAuth } from './auth/AuthContext'
import AdminLayout from './layouts/AdminLayout'
import Login from './pages/Login'
import { applyVoucherPaperSettings } from './printPaper'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Stores = lazy(() => import('./pages/Stores'))
const Categories = lazy(() => import('./pages/Categories'))
const Products = lazy(() => import('./pages/Products'))
const ProductPriceLogs = lazy(() => import('./pages/ProductPriceLogs'))
const Inventory = lazy(() => import('./pages/Inventory'))
const StockLogs = lazy(() => import('./pages/StockLogs'))
const ProcessLogs = lazy(() => import('./pages/ProcessLogs'))
const StockCountLogs = lazy(() => import('./pages/StockCountLogs'))
const StoreCount = lazy(() => import('./pages/StoreCount'))
const Warehouses = lazy(() => import('./pages/Warehouses'))
const Departments = lazy(() => import('./pages/Departments'))
const Orders = lazy(() => import('./pages/Orders'))
const Users = lazy(() => import('./pages/Users'))
const Printers = lazy(() => import('./pages/Printers'))
const PrintTemplates = lazy(() => import('./pages/PrintTemplates'))
const PrintLogs = lazy(() => import('./pages/PrintLogs'))
const Statistics = lazy(() => import('./pages/Statistics'))

dayjs.locale('zh-cn')

// antd 的语言包是 CJS 产物，打包器可能把 default 再包一层；
// 不解包时 ConfigProvider 拿不到语言包，日期/月份面板等内置文案会退回英文。
const zhCN = (zhCNImport as unknown as { default?: typeof zhCNImport }).default ?? zhCNImport

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) {
    return <div className="loading-screen">正在验证登录状态...</div>
  }
  if (!user) {
    return <Navigate to="/login" replace />
  }
  return children
}

const router = createHashRouter([
  {
    path: '/login',
    element: <Login />,
  },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AdminLayout />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      { path: 'dashboard', element: <Dashboard /> },
      { path: 'stores', element: <Stores /> },
      { path: 'categories', element: <Categories /> },
      { path: 'products', element: <Products /> },
      { path: 'product-price-logs', element: <ProductPriceLogs /> },
      { path: 'inventory', element: <Inventory /> },
      { path: 'inventory/logs', element: <StockLogs /> },
      { path: 'inventory/process', element: <ProcessLogs /> },
      { path: 'inventory/counts', element: <StockCountLogs /> },
      { path: 'inventory/store-count', element: <StoreCount /> },
      { path: 'warehouses', element: <Warehouses /> },
      { path: 'departments', element: <Departments /> },
      { path: 'orders', element: <Orders /> },
      { path: 'users', element: <Users /> },
      { path: 'printers', element: <Printers /> },
      { path: 'print-templates', element: <PrintTemplates /> },
      { path: 'print-logs', element: <PrintLogs /> },
      { path: 'statistics', element: <Statistics /> },
    ],
  },
])

export default function App() {
  useEffect(() => {
    applyVoucherPaperSettings()
  }, [])

  // The browser draws its own print header/footer (title, URL, date, pages)
  // inside the paper margin box. The page cannot remove that band, but it can
  // make sure the title text is empty for every print entry point.
  useEffect(() => {
    let previousTitle = ''
    const handleBeforePrint = () => {
      previousTitle = document.title
      document.title = ''
    }
    const handleAfterPrint = () => {
      document.title = previousTitle
    }
    window.addEventListener('beforeprint', handleBeforePrint)
    window.addEventListener('afterprint', handleAfterPrint)
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint)
      window.removeEventListener('afterprint', handleAfterPrint)
    }
  }, [])

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#E8542E',
          borderRadius: 8,
          colorText: '#24292f',
          fontFamily: '"Noto Sans SC", "Source Han Sans SC", "Microsoft YaHei", sans-serif',
        },
      }}
    >
      <AuthProvider>
        <Suspense fallback={<div className="loading-screen">页面加载中...</div>}>
          <RouterProvider router={router} />
        </Suspense>
      </AuthProvider>
    </ConfigProvider>
  )
}
