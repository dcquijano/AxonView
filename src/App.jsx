import React, { lazy, Suspense, useState } from 'react';
import RemoteView from './components/RemoteView';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import UseCasesSection from './components/UseCasesSection';
import ComparisonSection from './components/ComparisonSection';
import SecurityAndPlatforms from './components/SecurityAndPlatforms';
import Footer from './components/Footer';

const LearnMoreModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.LearnMoreModal }))
);
const DownloadModal = lazy(() =>
  import('./components/Modals').then((m) => ({ default: m.DownloadModal }))
);

export default function App() {
  // A scanned pairing QR code (?connect=ID) opens the web viewer directly.
  const [activeView, setActiveView] = useState(() =>
    typeof window !== 'undefined' && /[?&](connect|lan)=/.test(window.location?.search || '') ? 'remote' : 'overview');
  const [selectedUseCase, setSelectedUseCase] = useState(null);
  const [downloadPlatform, setDownloadPlatform] = useState(null);

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      <Navbar activeView={activeView} onChangeView={setActiveView} onOpenDownload={setDownloadPlatform} />

      <main className="flex-1">
        {activeView === 'remote' ? (
          <RemoteView />
        ) : (
          <>
            <Hero onOpenDownload={(os) => setDownloadPlatform(os)} />
            <UseCasesSection onLearnMore={(item) => setSelectedUseCase(item)} />
            <ComparisonSection />
            <SecurityAndPlatforms onOpenDownload={(os) => setDownloadPlatform(os)} />
          </>
        )}
      </main>

      {activeView === 'overview' && <Footer />}

      {selectedUseCase && (
        <Suspense fallback={null}>
          <LearnMoreModal
            useCase={selectedUseCase}
            onClose={() => setSelectedUseCase(null)}
            onDownload={setDownloadPlatform}
          />
        </Suspense>
      )}
      {downloadPlatform && (
        <Suspense fallback={null}>
          <DownloadModal
            platform={downloadPlatform}
            onClose={() => setDownloadPlatform(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
