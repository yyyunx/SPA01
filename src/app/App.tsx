import { lazy, Suspense } from 'react'
import {
  ArrowDownRight,
  ArrowRight,
  Compass,
  LifeBuoy,
  MapPinned,
  SlidersHorizontal,
  Users,
} from 'lucide-react'
import { Link, Outlet, Route as PageRoute, Routes, useLocation } from 'react-router-dom'
import { accountPages } from '../account/account-routes'
import { PwaInstall, PwaStatus } from '../pwa/TripSyncPwa'
import { useOnlineStatus } from '../pwa/use-online-status'

const Account = lazy(() => import('../account/Account'))
const TripWorkspace = lazy(() => import('../trips/TripWorkspace'))
const InviteAccess = lazy(() => import('../trips/InviteAccess'))
const DemoWorkspace = lazy(() => import('../demo/DemoWorkspace'))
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

const highlights = [
  {
    icon: Users,
    label: '團體公平性',
    title: '每個人的想去，都值得被看見',
    description: '讓旅伴偏好參與排程，看看每個人的偏好滿足率，也照顧少數人的選擇。',
  },
  {
    icon: SlidersHorizontal,
    label: '多目標最佳化',
    title: '三種方案，選你的旅行步調',
    description: '偏好均衡、少移動、多安排行程。比較真正算出的取捨，再決定怎麼走。',
  },
  {
    icon: LifeBuoy,
    label: 'Trip Rescue',
    title: '突然下雨，也能接著走',
    description: '回報下雨、延誤或休館，保留已完成與固定活動，預覽後再套用救援安排。',
  },
]

function Home() {
  return (
    <main id="main" className="container home">
      <section className="hero" aria-labelledby="home-title">
        <div className="hero-copy">
          <p className="hero-eyebrow">旅行有不同想法，也能有共同的方向</p>
          <h1 id="home-title">
            一起規劃，
            <br />
            一起<span>出發。</span>
          </h1>
          <p>
            把每個人的想去，排成大家都期待的旅程。一起選景點、比較行程，遇到變動也能從容接著走。
          </p>
          <div className="hero-actions">
            <Link className="button button-primary" to="/demo">
              一鍵體驗完整高雄旅程 <ArrowRight size={19} aria-hidden="true" />
            </Link>
            <Link className="hero-secondary" to="/guest">
              建立自己的本機旅程 <ArrowRight size={19} aria-hidden="true" />
            </Link>
            <a className="hero-learn" href="#planning">
              探索 TripSync <ArrowDownRight size={17} aria-hidden="true" />
            </a>
          </div>
          <p className="hero-note">免登入先體驗 · 高雄港都三天兩夜 · 五位虛構中山大學生</p>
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
      <section className="planning-section" aria-labelledby="planning-title" id="planning">
        <div className="planning-heading">
          <div>
            <p className="section-eyebrow">從出發前，到旅途中的每一次決定</p>
            <h2 id="planning-title">一起旅行，也照顧不同的步調。</h2>
          </div>
          <p>收藏投票、多人協作、預算分帳，都在同一趟旅程。</p>
        </div>
        <div className="highlights">
          {highlights.map(({ icon: Icon, label, title, description }) => (
            <article className="highlight" key={title}>
              <div className="highlight-label">
                <Icon size={21} aria-hidden="true" />
                <span>{label}</span>
              </div>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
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
