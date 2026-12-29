/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, useState } from 'react';
import Header from './components/Header';
import Footer from './components/Footer';
import HomeView from './components/HomeView';
const UsefulLayersView = React.lazy(() => import('./components/UsefulLayersView'));
const SdmExplorerView = React.lazy(() => import('./components/SdmExplorerView'));
const IdentifyView = React.lazy(() => import('./components/IdentifyView'));
const BlitzGapView = React.lazy(() => import('./components/BlitzGapView'));
const AboutView = React.lazy(() => import('./components/AboutView'));
const ContactView = React.lazy(() => import('./components/ContactView'));
import { LanguageProvider, useLanguage } from './lib/LanguageContext';

export default function App() {
  return (
    <LanguageProvider>
      <AppContent />
    </LanguageProvider>
  );
}

const VALID_TABS = ['home', 'useful-layers', 'sdm-explorer', 'identify', 'blitz-gap', 'about', 'contact'];

const TITLES: Record<string, [string, string]> = {
  'useful-layers': ['10 useful layers', '10 couches utiles'],
  'sdm-explorer': ['Species distribution models', "Modèles de distribution d'espèces"],
  identify: ['What to identify next', 'Quoi identifier ensuite'],
  'blitz-gap': ['Blitz the Gap', 'Blitz the Gap'],
  about: ['About', 'À propos'],
  contact: ['Contact', 'Contact'],
};

function AppContent() {
  const { lang } = useLanguage();
  const [hashQuery, setHashQuery] = useState(() => window.location.hash.split('?')[1] ?? '');
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const hash = window.location.hash.replace('#', '').split('?')[0];
      if (VALID_TABS.includes(hash)) {
        return hash;
      }
    }
    return 'home';
  });

  React.useEffect(() => {
    document.documentElement.lang = lang.toLowerCase(); // screen readers pick their voice from this
    const name = TITLES[activeTab]?.[lang === 'FR' ? 1 : 0];
    document.title = name ? `${name} | openbiodiversity.ca` : `openbiodiversity.ca | ${lang === 'FR' ? 'Couches de biodiversité canadienne' : 'Canadian Biodiversity Layers'}`;
  }, [activeTab, lang]);

  // Sync activeTab to URL Hash
  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const currentHash = window.location.hash.replace('#', '').split('?')[0];
      if (currentHash !== activeTab) {
        window.location.hash = activeTab;
      }
    }
  }, [activeTab]);

  // Listen for hash changes (e.g., browser back/forward buttons)
  React.useEffect(() => {
    const handleHashChange = () => {
      setHashQuery(window.location.hash.split('?')[1] ?? '');
      const hash = window.location.hash.replace('#', '').split('?')[0];
      setActiveTab(VALID_TABS.includes(hash) ? hash : 'home');
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  React.useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    if (document.body) {
      document.body.scrollTop = 0;
    }
  }, [activeTab]);


  const renderActiveView = () => {
    switch (activeTab) {
      case 'home':
        return <HomeView />;
      case 'useful-layers':
        return <UsefulLayersView />;
      case 'sdm-explorer':
        return <SdmExplorerView key={hashQuery} />; // a link opened in this tab starts the explorer from that link
      case 'identify':
        return <IdentifyView />;
      case 'blitz-gap':
        return <BlitzGapView />;
      case 'about':
        return <AboutView />;
      case 'contact':
        return <ContactView />;
      default:
        return <HomeView />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#faf9f6]/45 font-sans selection:bg-sage-200 selection:text-sage-900">
      
      {/* Dynamic Header Component */}
      <Header activeTab={activeTab} setActiveTab={setActiveTab} />

      {/* Main Structural Layout Content Frame */}
      <main
        id="main-content-frame"
        className={`flex-1 w-full ${
          activeTab === 'identify'
            ? 'px-2 sm:px-4 lg:px-5 pt-2 pb-4'
            : 'px-4 sm:px-6 lg:px-8 py-8'
        }`}
      >
        {/* Each page is its own chunk, so Home doesn't download the SDM explorer */}
        <Suspense fallback={<div role="status" className="min-h-screen py-24 text-center text-sm text-gray-500">{lang === 'FR' ? 'Chargement…' : 'Loading…'}</div>}>{renderActiveView()}</Suspense>
      </main>

      {/* Dynamic Footer Component */}
      <Footer setActiveTab={setActiveTab} />
      
    </div>
  );
}


