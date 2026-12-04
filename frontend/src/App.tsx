import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthScreen } from './components/AuthScreen';
import { LayoutShell } from './components/LayoutShell';
import { AISuggestionsPage } from './pages/AISuggestionsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExportCentrePage } from './pages/ExportCentrePage';
import { ImageAnnotationPage } from './pages/ImageAnnotationPage';
import { ImportDatasetPage } from './pages/ImportDatasetPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { QualityPage } from './pages/QualityPage';
import { ReviewQueuePage } from './pages/ReviewQueuePage';
import { SettingsPage } from './pages/SettingsPage';
import { TeamTasksPage } from './pages/TeamTasksPage';
import { TextAnnotationPage } from './pages/TextAnnotationPage';
import { VersionsPage } from './pages/VersionsPage';
import { useAuthStore } from './store/useAuthStore';

const queryClient = new QueryClient();

export const App: React.FC = () => {
  const token = useAuthStore((s) => s.token);

  if (!token) {
    return (
      <QueryClientProvider client={queryClient}>
        <AuthScreen />
      </QueryClientProvider>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <LayoutShell>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/import" element={<ImportDatasetPage />} />
            <Route path="/annotate/image" element={<ImageAnnotationPage />} />
            <Route path="/annotate/text" element={<TextAnnotationPage />} />
            <Route path="/ai-suggestions" element={<AISuggestionsPage />} />
            <Route path="/review-queue" element={<ReviewQueuePage />} />
            <Route path="/quality" element={<QualityPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/tasks" element={<TeamTasksPage />} />
            <Route path="/versions" element={<VersionsPage />} />
            <Route path="/exports" element={<ExportCentrePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </LayoutShell>
      </BrowserRouter>
    </QueryClientProvider>
  );
};

export default App;
