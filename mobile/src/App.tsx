import React, { useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import Home from './pages/Home';
import PdfTool from './pages/PdfTool';
import Compress from './pages/Compress';
import DocType from './pages/DocType';
import Capture from './pages/Capture';
import Review from './pages/Review';
import Tags from './pages/Tags';
import Done from './pages/Done';
import Settings from './pages/Settings';
import Onboard from './pages/Onboard';
import LedgerSetup from './pages/LedgerSetup';
import AccountList from './pages/AccountList';
import AccountNew from './pages/AccountNew';
import AccountDetail from './pages/AccountDetail';
import TransactionNew from './pages/TransactionNew';
import { ConfirmDialog } from './components/ConfirmDialog';
import { goBack, runInterceptors } from './lib/back';
import { useAutoDrain } from './hooks/useOfflineQueue';
import { useLedgerAutoDrain } from './lib/ledger';

const HOME = '/pdf';
const ROOT_PATHS = new Set([HOME, '/onboard']);
/** Trang gốc của các tab khác "Ảnh → PDF" (trang mặc định): back thì về Ảnh → PDF. Tab Thu chi gồm danh sách TK, trang TK và trang tạo sổ. */
const isTabRoot = (p: string) =>
  p === '/' || p === '/settings' || p === '/ledger' || p === '/ledger/setup' || /^\/ledger\/a\/[^/]+$/.test(p);

/**
 * Nút back cứng / cử chỉ vuốt back của Android: đi qua cùng logic với nút back trên header.
 * Ở trang chủ (và các tab gốc) thì hỏi trước khi thoát app.
 */
function useAndroidBack(onAskExit: () => void) {
  const navigate = useNavigate();
  const location = useLocation();
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;
  const askRef = useRef(onAskExit);
  askRef.current = onAskExit;

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    const handle = CapApp.addListener('backButton', () => {
      if (runInterceptors()) return;
      const path = pathRef.current;
      if (isTabRoot(path)) navigate(HOME, { replace: true });
      else if (ROOT_PATHS.has(path)) askRef.current();
      else goBack(navigate);
    });
    return () => {
      handle.then((h) => h.remove());
    };
  }, [navigate]);
}

export default function App() {
  const { t } = useTranslation();
  const [onboarded, setOnboarded] = useState(() => localStorage.getItem('doc-vault-onboarded') === 'true');
  const [askExit, setAskExit] = useState(false);
  useAndroidBack(() => setAskExit(true));
  useAutoDrain();
  useLedgerAutoDrain();
  // #root là vùng cuộn chung của mọi trang (src/index.css): sang trang mới thì về đầu trang.
  const { pathname } = useLocation();
  useEffect(() => {
    document.getElementById('root')?.scrollTo(0, 0);
  }, [pathname]);

  const guard = (el: React.ReactElement) => (onboarded ? el : <Navigate to="/onboard" replace />);

  return (
    <>
      <Routes>
        <Route path="/onboard" element={<Onboard onComplete={() => setOnboarded(true)} />} />
        <Route path="/" element={guard(<Home />)} />
        <Route path="/pdf" element={guard(<PdfTool />)} />
        <Route path="/compress" element={guard(<Compress />)} />
        <Route path="/doctype" element={guard(<DocType />)} />
        <Route path="/capture" element={guard(<Capture />)} />
        <Route path="/review" element={guard(<Review />)} />
        <Route path="/tags" element={guard(<Tags />)} />
        <Route path="/done" element={guard(<Done />)} />
        <Route path="/search" element={<Navigate to="/" replace />} />
        <Route path="/folder" element={<Navigate to="/" replace />} />
        <Route path="/settings" element={guard(<Settings />)} />
        <Route path="/ledger" element={guard(<AccountList />)} />
        <Route path="/ledger/setup" element={guard(<LedgerSetup />)} />
        <Route path="/ledger/new" element={guard(<AccountNew />)} />
        <Route path="/ledger/a/:id" element={guard(<AccountDetail />)} />
        <Route path="/ledger/a/:id/new/:kind" element={guard(<TransactionNew />)} />
        <Route path="*" element={<Navigate to={onboarded ? HOME : '/onboard'} replace />} />
      </Routes>
      <ConfirmDialog
        open={askExit}
        title={t('exit_title')}
        confirmLabel={t('exit_confirm')}
        onConfirm={() => {
          setAskExit(false);
          CapApp.exitApp();
        }}
        onCancel={() => setAskExit(false)}
      />
    </>
  );
}
