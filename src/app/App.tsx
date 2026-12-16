import { lazy, Suspense } from 'react'
import { ArrowRight, Compass, MapPinned, Route, UserRound } from 'lucide-react'
import { Link, NavLink, Outlet, Route as PageRoute, Routes, useLocation } from 'react-router-dom'
import { accountPages } from '../account/account-routes'
import { PwaInstall, PwaStatus } from '../pwa/TripSyncPwa'
import { useOnlineStatus } from '../pwa/use-online-status'

const Account = lazy(() => import('../account/Account'))
const TripWorkspace = lazy(() => import('../trips/TripWorkspace'))
const InviteAccess = lazy(() => import('../trips/InviteAccess'))
const DemoWorkspace = lazy(() => import('../demo/DemoWorkspace'))
const DemoPracticeWorkspace = lazy(() => import('../demo/DemoPracticeWorkspace'))
const SessionLinks = lazy(() => import('../account/SessionLinks'))
const GuestWorkspace = lazy(() => import('../guest/GuestWorkspace'))
const GuestImportWorkspace = lazy(() => import('../guest/GuestImportWorkspace'))

function Shell() {
  const online = useOnlineStatus()
  const { pathname } = useLocation()
  return (
    <>
      <a className="skip-link" href="#main">
        跳到主要內容
      </a>
      <header className="site-header">
        <div className="container header-content">
          <Link className="brand" to="/" aria-label="TripSync 首頁">
            <span className="brand-icon">
              <Compass size={24} aria-hidden="true" />
            </span>
            TripSync
          </Link>
          <nav aria-label="主要導覽">
            <NavLink className="header-link header-workspace-link" to="/demo">
              <Route size={17} aria-hidden="true" />
              示範旅程
            </NavLink>
            <NavLink className="header-link header-workspace-link" to="/guest" end>
              <UserRound size={17} aria-hidden="true" />
              訪客模式
            </NavLink>
            <Suspense
              fallback={
                <span className="header-link" role="status">
                  確認帳號中…
                </span>
              }
            >
              <SessionLinks />
            </Suspense>
          </nav>
        </div>
      </header>
      <PwaStatus online={online} demo={/^\/demo\/?$/iu.test(pathname)} />
      <Outlet />
      <footer className="site-footer">
        <div className="container footer-content">
          <span>TripSync</span>
          <PwaInstall online={online} />
          <span>多人旅遊規劃</span>
        </div>
      </footer>
    </>
  )
}

function Home() {
  return (
    <main id="main" className="container home">
      <section className="hero" aria-labelledby="home-title">
        <div className="hero-copy">
          <h1 id="home-title">多人旅程規劃</h1>
          <p>收藏景點、安排每日行程、和旅伴分帳。</p>
          <div className="hero-actions">
            <Link className="button button-primary" to="/demo">
              一鍵體驗完整高雄旅程 <ArrowRight size={19} aria-hidden="true" />
            </Link>
            <Link className="hero-secondary" to="/guest">
              建立自己的本機旅程 <ArrowRight size={19} aria-hidden="true" />
            </Link>
          </div>
          <p className="hero-note">虛構示範・免登入</p>
        </div>
        <figure className="hero-figure">
          <img
            width="1440"
            height="1080"
            src="/kaohsiung-sizihwan.webp"
            alt="從國立中山大學望見西子灣的夕陽與海面倒影"
            fetchPriority="high"
          />
          <figcaption>
            <div>
              <MapPinned size={17} aria-hidden="true" /> 高雄西子灣
            </div>
            <a
              href="https://commons.wikimedia.org/wiki/File:The_Sunset_in_National_Sun_Yat-sen_University.jpg"
              aria-label="西子灣照片來源，Tze Chiang Hao，CC BY-SA 4.0"
            >
              Tze Chiang Hao · CC BY-SA 4.0
            </a>
          </figcaption>
        </figure>
      </section>
    </main>
  )
}

function MissingPage() {
  return (
    <main id="main" className="container simple-page">
      <h1>找不到這個頁面</h1>
      <p>請確認網址，或回到 TripSync 首頁。</p>
      <Link className="button button-primary" to="/">
        回到首頁
      </Link>
    </main>
  )
}

export function App() {
  return (
    <Routes>
      <PageRoute path="/" element={<Shell />}>
        <PageRoute index element={<Home />} />
        <PageRoute
          path="guest"
          element={
            <Suspense
              fallback={
                <main id="main" className="container simple-page">
                  <p role="status">正在開啟本機旅程…</p>
                </main>
              }
            >
              <GuestWorkspace />
            </Suspense>
          }
        >
          <PageRoute path="places/:placeId/edit" element={<Outlet />} />
        </PageRoute>
        <PageRoute
          path="demo"
          element={
            <Suspense
              fallback={
                <main id="main" className="container simple-page">
                  <p role="status">正在開啟虛構示範…</p>
                </main>
              }
            >
              <DemoWorkspace />
            </Suspense>
          }
        />
        <PageRoute
          path="demo/new"
          element={
            <Suspense fallback={<main id="main" className="container simple-page"><p role="status">正在開啟虛構示範…</p></main>}>
              <DemoPracticeWorkspace />
            </Suspense>
          }
        >
          <PageRoute path="places/:placeId/edit" element={<Outlet />} />
        </PageRoute>
        <PageRoute
          path="guest/import"
          element={
            <Suspense
              fallback={
                <main id="main" className="container simple-page">
                  <p role="status">正在載入匯入預覽…</p>
                </main>
              }
            >
              <GuestImportWorkspace />
            </Suspense>
          }
        />
        {accountPages.map((path) => (
          <PageRoute
            key={path}
            path={path}
            element={
              <Suspense
                fallback={
                  <main id="main" className="container simple-page">
                    <p role="status">正在載入帳號服務…</p>
                  </main>
                }
              >
                <Account page={path} />
              </Suspense>
            }
          />
        ))}
        {['trips', 'trips/:tripId'].map((path) => (
          <PageRoute
            key={path}
            path={path}
            element={
              <Suspense
                fallback={
                  <main id="main" className="container simple-page">
                    <p role="status">正在載入旅程…</p>
                  </main>
                }
              >
                <TripWorkspace />
              </Suspense>
            }
          />
        ))}
        <PageRoute
          path="invite/:tripId/:token"
          element={
            <Suspense
              fallback={
                <main id="main" className="container simple-page">
                  <p role="status">正在載入邀請…</p>
                </main>
              }
            >
              <InviteAccess />
            </Suspense>
          }
        />
        <PageRoute path="*" element={<MissingPage />} />
      </PageRoute>
    </Routes>
  )
}
