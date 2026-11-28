export function createWorkspaceRequests() {
  let nextRead = 0;
  let appliedRead = 0;
  let writing = false;
  return {
    async read(request, onSuccess, onError) {
      const revision = ++nextRead;
      try {
        const result = await request();
        if (revision > appliedRead) {
          appliedRead = revision;
          onSuccess(result);
        }
      } catch (error) {
        if (revision > appliedRead) {
          appliedRead = revision;
          onError(error);
        }
      }
    },
    async write(request, onSuccess, onPending) {
      if (writing) return;
      writing = true;
      onPending(true);
      try {
        const result = await request();
        appliedRead = nextRead;
        onSuccess(result);
      } finally {
        writing = false;
        onPending(false);
      }
    },
  };
}
