import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import UseCasesSection from './components/UseCasesSection';
import ComparisonSection from './components/ComparisonSection';
import SecurityAndPlatforms from './components/SecurityAndPlatforms';
import RemoteDesktopWorkspace from './components/RemoteDesktopWorkspace';
import Footer from './components/Footer';
import { LearnMoreModal, DownloadModal } from './components/Modals';

export default function App() {
  const isElectron =
    typeof window !== 'undefined' && Boolean(window.veloxDesktop?.isElectron);
  const isNativeMobile = Capacitor.isNativePlatform();

  const [activeView, setActiveView] = useState(
    isElectron || isNativeMobile ? 'remote' : 'overview'
  );
  const [selectedUseCase, setSelectedUseCase] = useState(null);
  const [downloadPlatform, setDownloadPlatform] = useState(null);

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      <Navbar
        activeView={activeView}
        onChangeView={setActiveView}
        onOpenDownload={(os) => setDownloadPlatform(os)}
        isApp={isElectron || isNativeMobile}
      />

      <main className="flex-1">
        {activeView === 'remote' ? (
          <RemoteDesktopWorkspace
            onOpenDownload={(os) => setDownloadPlatform(os)}
            onViewOverview={() => setActiveView('overview')}
          />
        ) : (
          <>
            <Hero onOpenDownload={(os) => setDownloadPlatform(os)} />
            <UseCasesSection onLearnMore={(item) => setSelectedUseCase(item)} />
            <ComparisonSection />
            <SecurityAndPlatforms onOpenDownload={(os) => setDownloadPlatform(os)} />
          </>
        )}
      </main>

      <Footer />

      <LearnMoreModal
        useCase={selectedUseCase}
        onClose={() => setSelectedUseCase(null)}
        onDownload={(os) => setDownloadPlatform(os)}
      />
      <DownloadModal
        platform={downloadPlatform}
        onClose={() => setDownloadPlatform(null)}
      />
    </div>
  );
}
