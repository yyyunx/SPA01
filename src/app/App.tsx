import { lazy, Suspense } from 'react'
import { ArrowDownRight, ArrowRight, Compass, MapPinned, Route, WalletCards } from 'lucide-react'
import { Link, Outlet, Route as PageRoute, Routes, useLocation } from 'react-router-dom'
import { accountPages } from '../account/account-routes'
import { PublicAccountLinks } from './AccountLinks'

const Account = lazy(() => import('../account/Account'))
const TripWorkspace = lazy(() => import('../trips/TripWorkspace'))
const InviteAccess = lazy(() => import('../trips/InviteAccess'))
const DemoWorkspace = lazy(() => import('../demo/DemoWorkspace'))
const SessionLinks = lazy(() => import('../account/SessionLinks'))
const GuestWorkspace = lazy(() => import('../guest/GuestWorkspace'))
const GuestImportWorkspace = lazy(() => import('../guest/GuestImportWorkspace'))

function Shell() {
  const { pathname } = useLocation()
  const privateWorkspace = /^\/(?:trips(?:\/|$)|profile(?:\/|$)|guest\/import(?:\/|$))/u.test(
    pathname,
  )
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
            {privateWorkspace ? (
              <Suspense fallback={<span className="header-link">確認帳號中…</span>}>
                <SessionLinks />
              </Suspense>
            ) : (
              <PublicAccountLinks />
            )}
          </nav>
        </div>
      </header>
      <Outlet />
      <footer className="site-footer">
        <div className="container footer-content">
          <span>TripSync</span>
          <span>多人旅遊規劃</span>
        </div>
      </footer>
    </>
  )
}

const highlights = [
  {
    icon: MapPinned,
    title: '把想去的地方放在一起',
    description: '收藏景點、投票，讓每位旅伴都能參與安排。',
  },
  {
    icon: Route,
    title: '遇到變動，接著走',
    description: '比較安排，遇到延誤或休館時，重新規劃當天剩餘行程。',
  },
  {
    icon: WalletCards,
    title: '旅費一筆筆對清楚',
    description: '分開看代墊、分攤、應收應付與還款紀錄。',
  },
]

function Home() {
  return (
    <main id="main" className="container home">
      <section className="hero" aria-labelledby="home-title">
        <div className="hero-copy">
          <h1 id="home-title">
            一起規劃，
            <br />
            一起<span>出發。</span>
          </h1>
          <p>
            把旅伴想去的地方、能用的時間和旅費放在同一趟旅程。先做共同決定，遇到臨時變動也能接著走。
          </p>
          <div className="hero-actions">
            <Link className="button button-primary" to="/demo">
              一鍵體驗完整台南旅程 <ArrowRight size={19} aria-hidden="true" />
            </Link>
            <Link className="button button-outlined" to="/guest">
              建立自己的本機旅程 <ArrowRight size={19} aria-hidden="true" />
            </Link>
            <a className="hero-learn" href="#planning">
              探索 TripSync <ArrowDownRight size={17} aria-hidden="true" />
            </a>
          </div>
        </div>
        <figure className="hero-figure">
          <img
            width="1122"
            height="1402"
            src="/taiwan-coast.jpg"
            alt="陡峭山脈沿著台灣東岸延伸至太平洋的意象"
            fetchPriority="high"
          />
          <figcaption>
            <MapPinned size={17} aria-hidden="true" /> 台灣東岸
          </figcaption>
        </figure>
      </section>
      <section className="highlights" aria-label="TripSync 規劃方式" id="planning">
        {highlights.map(({ icon: Icon, title, description }) => (
          <article className="highlight" key={title}>
            <Icon size={23} aria-hidden="true" />
            <h2>{title}</h2>
            <p>{description}</p>
          </article>
        ))}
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
        />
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
