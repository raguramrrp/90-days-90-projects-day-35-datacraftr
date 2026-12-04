export type RoleType = 'Administrator' | 'Project Manager' | 'Annotator' | 'Reviewer';

export interface User {
  id: number;
  email: string;
  full_name: string;
  global_role: RoleType;
  is_active: boolean;
  preferences_json: Record<string, unknown>;
  created_at: string;
}

export interface Label {
  id: number;
  project_id: number;
  name: string;
  color: string;
  shortcut_key?: string | null;
  description?: string | null;
  created_at: string;
}

export interface Project {
  id: number;
  name: string;
  description?: string | null;
  project_type: string;
  status: 'active' | 'archived';
  settings_json: Record<string, unknown>;
  created_by_id?: number | null;
  created_at: string;
  updated_at: string;
  total_files: number;
  annotated_files: number;
  reviewed_files: number;
  quality_score?: number | null;
  preview_file_id?: number | null;
  labels: Label[];
}

export interface ProjectMember {
  id: number;
  project_id: number;
  user_id: number;
  user_name: string;
  user_email: string;
  role: RoleType;
  created_at: string;
}

export interface DatasetFile {
  id: number;
  dataset_id: number;
  project_id: number;
  filename: string;
  file_ext: string;
  mime_type: string;
  modality: 'image' | 'text';
  file_size_bytes: number;
  sha256_hash: string;
  perceptual_hash?: string | null;
  width?: number | null;
  height?: number | null;
  text_content?: string | null;
  split: 'train' | 'val' | 'test' | 'unassigned';
  annotation_status: 'unannotated' | 'in_progress' | 'annotated' | 'reviewed' | 'rejected';
  metadata_json: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  annotation_count: number;
}

export interface AnnotationAttribute {
  id: number;
  key: string;
  value: string;
}

export interface ImageAnnotation {
  id: number;
  file_id: number;
  project_id: number;
  label_id?: number | null;
  label_name?: string | null;
  tool_type: 'bbox' | 'polygon' | 'point' | 'classification' | 'mask';
  geometry_json: Record<string, any>;
  color: string;
  review_status: 'pending' | 'approved' | 'rejected' | 'needs_correction';
  is_ai_generated: boolean;
  confidence?: number | null;
  created_by_id?: number | null;
  created_at: string;
  updated_at: string;
  attributes: AnnotationAttribute[];
}

export interface TextAnnotation {
  id: number;
  file_id: number;
  project_id: number;
  label_id?: number | null;
  label_name?: string | null;
  label_color?: string | null;
  annotation_type: 'ner' | 'sentiment' | 'classification' | 'span';
  start_offset?: number | null;
  end_offset?: number | null;
  selected_text?: string | null;
  sentiment_value?: string | null;
  review_status: 'pending' | 'approved' | 'rejected' | 'needs_correction';
  is_ai_generated: boolean;
  confidence?: number | null;
  created_by_id?: number | null;
  created_at: string;
  updated_at: string;
  attributes: AnnotationAttribute[];
}

export interface AISuggestion {
  id: number;
  file_id: number;
  filename?: string | null;
  project_id: number;
  modality: 'image' | 'text';
  model_name: string;
  suggested_label_name: string;
  tool_or_type: string;
  payload_json: Record<string, any>;
  confidence?: number | null;
  status: 'pending' | 'accepted' | 'rejected';
  error_message?: string | null;
  created_at: string;
}

export interface QualityIssue {
  id: number;
  project_id: number;
  file_id?: number | null;
  filename?: string | null;
  issue_type: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  explanation: string;
  suggested_correction: string;
  details_json: Record<string, unknown>;
  status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
  updated_at: string;
}

export interface QualitySummary {
  project_id: number;
  quality_score?: number | null;
  formula_explanation: string;
  checks: {
    valid_annotations: boolean;
    no_duplicates: boolean;
    balanced_classes: boolean;
    no_missing_labels: boolean;
  };
  open_high: number;
  open_medium: number;
  open_low: number;
  total_open: number;
  issues: QualityIssue[];
}

export interface AnnotationTask {
  id: number;
  project_id: number;
  project_name?: string | null;
  title: string;
  description?: string | null;
  assignee_id?: number | null;
  assignee_name?: string | null;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in_progress' | 'in_review' | 'completed';
  due_date?: string | null;
  file_ids_json: number[];
  completed_count: number;
  total_count: number;
  comments_json: Array<{ id: string; author_id: number; author_name: string; body: string; created_at: string }>;
  created_at: string;
  updated_at: string;
}

export interface DatasetVersion {
  id: number;
  project_id: number;
  version_number: string;
  change_summary: string;
  stats_json: Record<string, number>;
  created_by_id?: number | null;
  created_by_name?: string | null;
  created_at: string;
}

export interface ExportJob {
  id: number;
  project_id: number;
  format: string;
  filters_json: Record<string, unknown>;
  file_size_bytes: number;
  item_count: number;
  validation_passed: boolean;
  validation_notes?: string | null;
  status: string;
  created_at: string;
}

export interface DashboardOverview {
  total_projects: number;
  total_samples: number;
  annotated_samples: number;
  reviewed_samples: number;
  quality_score?: number | null;
  pending_review_count: number;
  quality_checks: {
    valid_annotations: boolean;
    no_duplicates: boolean;
    balanced_classes: boolean;
    no_missing_labels: boolean;
  };
  progress_series: Array<{ date: string; label: string; annotated: number; reviewed: number }>;
  class_distribution: Array<{ name: string; count: number; percentage: number; color: string }>;
  recent_projects: Array<{
    id: number;
    name: string;
    project_type: string;
    status: string;
    item_count: number;
    annotated_count: number;
    preview_file_id?: number | null;
  }>;
  pending_tasks: Array<{
    id: number;
    project_id: number;
    project_name: string;
    title: string;
    priority: string;
    status: string;
    due_date?: string | null;
    preview_file_id?: number | null;
  }>;
  recent_activity: Array<{
    id: number;
    action: string;
    summary: string;
    user_name: string;
    project_id?: number | null;
    created_at: string;
  }>;
}
