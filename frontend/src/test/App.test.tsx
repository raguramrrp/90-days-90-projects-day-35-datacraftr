import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { useAuthStore } from '../store/useAuthStore';

describe('DATACRAFTR App', () => {
  beforeEach(() => {
    localStorage.clear();
    useAuthStore.setState({ token: null, user: null });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          total_projects: 0,
          total_samples: 0,
          annotated_samples: 0,
          reviewed_samples: 0,
          quality_score: null,
          pending_review_count: 0,
          quality_checks: {
            valid_annotations: true,
            no_duplicates: true,
            balanced_classes: true,
            no_missing_labels: true,
          },
          progress_series: [],
          class_distribution: [],
          recent_projects: [],
          pending_tasks: [],
          recent_activity: [],
        }),
      }),
    );
  });

  it('renders DATACRAFTR sign-in screen when unauthenticated', () => {
    render(<App />);
    expect(screen.getByText('DATACRAFTR')).toBeInTheDocument();
    expect(screen.getByText('Annotate • Validate • Train')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign In to Workspace/i })).toBeInTheDocument();
  });

  it('renders dashboard hero and all 13 navigation items when authenticated', async () => {
    useAuthStore.setState({
      token: 'test-token',
      user: {
        id: 1,
        email: 'admin@datacraftr.local',
        full_name: 'Admin User',
        global_role: 'Administrator',
        is_active: true,
        preferences_json: {},
        created_at: new Date().toISOString(),
      },
    });
    render(<App />);
    expect(await screen.findByText(/Build Better Datasets/i)).toBeInTheDocument();
    for (const label of [
      'Dashboard',
      'Projects',
      'Import Dataset',
      'Image Annotation',
      'Text Annotation',
      'AI Suggestions',
      'Review Queue',
      'Dataset Quality',
      'Analytics',
      'Team Tasks',
      'Dataset Versions',
      'Export Centre',
      'Settings',
    ]) {
      expect(screen.getByRole('link', { name: new RegExp(label, 'i') })).toBeInTheDocument();
    }
  });
});
