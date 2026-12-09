export interface QuizOption {
  id: string;
  position: number;
  text: string;
  isCorrect: boolean;
}

export interface QuizQuestion {
  id: string;
  position: number;
  prompt: string;
  explanation: string | null;
  attemptCount: number;
  options: QuizOption[];
}

export interface SubChapterDetail {
  id: string;
  title: string;
  summary: string | null;
  isRequired: boolean;
  status: 'DRAFT' | 'PUBLISHED';
  chapter: { id: string; title: string; position: number; course: { id: string; title: string } };
  video: {
    provider: 'VDOCIPHER' | 'DEV_LOCAL';
    externalId: string;
    title: string;
    durationSec: number;
    status: string;
  } | null;
  resources: {
    id: string;
    title: string;
    fileSizeBytes: number;
    pageCount: number | null;
    createdAt: string;
  }[];
  quiz: {
    id: string;
    status: 'DRAFT' | 'PUBLISHED';
    publishedAt: string | null;
    questions: QuizQuestion[];
  } | null;
  studentsStarted: number;
  videoLookupAvailable: boolean;
  problems: string[];
}
