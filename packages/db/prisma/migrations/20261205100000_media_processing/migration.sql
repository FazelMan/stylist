-- Decision Q60 (SCP-0003): non-AI job type for processing uploaded product images in ai-worker.
ALTER TYPE "JobType" ADD VALUE 'MEDIA_PROCESS';
