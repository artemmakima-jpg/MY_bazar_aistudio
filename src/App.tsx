import {MotionConfig} from 'motion/react';
import {useEffect, useRef} from 'react';
import {BrowserRouter, Route, Routes, useLocation, useNavigate} from 'react-router-dom';
import {AuthModal} from './components/AuthModal';
import {ErrorBoundary} from './components/ErrorBoundary';
import {Footer} from './components/Footer';
import {Header} from './components/Header';
import {MobileBottomNav} from './components/MobileBottomNav';
import {NetworkStatusBanner} from './components/NetworkStatusBanner';
import {SeasonEffects} from './components/SeasonEffects';
import {SplashOverlay} from './components/SplashOverlay';
import {AuthProvider, useAuth} from './context/AuthContext';
import {CartProvider} from './context/CartContext';
import {CatalogProvider} from './context/CatalogContext';
import {FavoritesProvider} from './context/FavoritesContext';
import {ThemeProvider} from './context/ThemeContext';
import {AboutPage} from './pages/AboutPage';
import {AdminPage} from './pages/AdminPage';
import {CartPage} from './pages/CartPage';
import {CatalogPage} from './pages/CatalogPage';
import {ChatPage} from './pages/ChatPage';
import {CheckoutPage} from './pages/CheckoutPage';
import {FavoritesPage} from './pages/FavoritesPage';
import {HomePage} from './pages/HomePage';
import {MyListingsPage} from './pages/MyListingsPage';
import {ProductDetailPage} from './pages/ProductDetailPage';
import {SellPage} from './pages/SellPage';

function ScrollToTop() {
  const {pathname, hash} = useLocation();
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      document.body.style.paddingRight = '';
    }
    if (hash) {
      const el = document.getElementById(hash.slice(1));
      if (el) {
        el.scrollIntoView({behavior: 'smooth'});
        return;
      }
    }
    window.scrollTo({top: 0, behavior: 'auto'});
  }, [pathname, hash]);
  return null;
}

function AuthRouteSync() {
  const {pathname, search} = useLocation();
  const navigate = useNavigate();
  const {user, authReady, authModalOpen, openAuthModal} = useAuth();
  const openedForRef = useRef<string | null>(null);

  const authParam = new URLSearchParams(search).get('auth');
  const isAuthPath = pathname === '/login' || pathname === '/register' || pathname === '/auth';
  const requestedTab =
    pathname === '/login' || authParam === 'login'
      ? 'login'
      : pathname === '/register' || pathname === '/auth' || authParam === 'register'
        ? 'register'
        : null;

  useEffect(() => {
    if (!authReady) return;

    if (!requestedTab) {
      openedForRef.current = null;
      return;
    }

    const routeKey = `${pathname}${search}`;

    if (user) {
      if (isAuthPath) {
        navigate('/', {replace: true});
      } else if (authParam) {
        const nextParams = new URLSearchParams(search);
        nextParams.delete('auth');
        const qs = nextParams.toString();
        navigate(qs ? `${pathname}?${qs}` : pathname, {replace: true});
      }
      return;
    }

    if (openedForRef.current !== routeKey) {
      openedForRef.current = routeKey;
      openAuthModal(requestedTab);
    } else if (!authModalOpen) {
      if (isAuthPath) {
        navigate('/', {replace: true});
      } else if (authParam) {
        const nextParams = new URLSearchParams(search);
        nextParams.delete('auth');
        const qs = nextParams.toString();
        navigate(qs ? `${pathname}?${qs}` : pathname, {replace: true});
      }
    }
  }, [
    authReady,
    authModalOpen,
    authParam,
    isAuthPath,
    navigate,
    openAuthModal,
    pathname,
    requestedTab,
    search,
    user,
  ]);

  return null;
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <BrowserRouter>
          <AuthProvider>
            <ThemeProvider>
              <CatalogProvider>
                <FavoritesProvider>
                  <CartProvider>
                    <SplashOverlay />
                    <NetworkStatusBanner />
                    <ScrollToTop />
                    <AuthRouteSync />
                    <div className="relative min-h-screen flex flex-col season-page-bg text-slate-900 dark:text-slate-100">
                      <SeasonEffects />
                      <Header />
                      <AuthModal />
                      <main className="relative z-[var(--z-content)] flex-1 flex flex-col">
                        <Routes>
                          <Route path="/" element={<HomePage />} />
                          <Route path="/login" element={<HomePage />} />
                          <Route path="/register" element={<HomePage />} />
                          <Route path="/auth" element={<HomePage />} />
                          <Route path="/catalog" element={<CatalogPage />} />
                          <Route path="/product/:id" element={<ProductDetailPage />} />
                          <Route path="/favorites" element={<FavoritesPage />} />
                          <Route path="/cart" element={<CartPage />} />
                          <Route path="/checkout" element={<CheckoutPage />} />
                          <Route path="/about" element={<AboutPage />} />
                          <Route path="/sell" element={<SellPage />} />
                          <Route path="/my-listings" element={<MyListingsPage />} />
                          <Route path="/chat" element={<ChatPage />} />
                          <Route path="/admin" element={<AdminPage />} />
                          <Route path="*" element={<HomePage />} />
                        </Routes>
                      </main>
                      <Footer />
                      <MobileBottomNav />
                    </div>
                  </CartProvider>
                </FavoritesProvider>
              </CatalogProvider>
            </ThemeProvider>
          </AuthProvider>
        </BrowserRouter>
      </ErrorBoundary>
    </MotionConfig>
  );
}
