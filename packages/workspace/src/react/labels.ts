export const english = {
  more: 'More actions', save: 'Save', sessions: 'Sessions',
  newTab: 'New tab', closeTab: 'Close tab', rename: 'Rename tab', tabs: 'Terminal tabs',
  newTerminal: 'New terminal', empty: 'No open terminals', background: 'Background sessions',
  attach: 'Reopen', splitRight: 'Split right', splitDown: 'Split down', maximize: 'Maximize',
  restore: 'Restore', closePane: 'Close pane', resize: 'Resize panes', cancel: 'Cancel',
  move: 'Move pane', left: 'To left edge', right: 'To right edge', up: 'To top edge', down: 'To bottom edge',
  keep: 'Keep in background', disconnect: 'Disconnect', end: 'Disconnect and end shell',
  confirm: 'Close running sessions?', risk: 'Disconnecting may stop running tasks.',
  endsSession: 'Disconnecting ends this session.', stops: 'Disconnecting ends the shell.', safe: 'The host keeps the session running.',
  failedClose: 'Could not close', closeAll: 'Close all sessions', dismiss: 'Dismiss',
  idle: 'Idle', connecting: 'Connecting', connected: 'Connected', closing: 'Closing',
  disconnected: 'Disconnected', exited: 'Exited', failed: 'Failed', disposed: 'Disposed',
};

export type WorkspaceLabels = typeof english;

export const chinese: WorkspaceLabels = {
  more: '更多操作', save: '保存', sessions: '会话',
  newTab: '新建标签页', closeTab: '关闭标签页', rename: '重命名标签页', tabs: '终端标签页',
  newTerminal: '新建终端', empty: '没有打开的终端', background: '后台会话',
  attach: '重新打开', splitRight: '向右分屏', splitDown: '向下分屏', maximize: '最大化',
  restore: '还原', closePane: '关闭窗格', resize: '调整分屏大小', cancel: '取消',
  move: '移动窗格', left: '移至最左侧', right: '移至最右侧', up: '移至最上方', down: '移至最下方',
  keep: '保留在后台', disconnect: '断开连接', end: '断开并结束 Shell',
  confirm: '关闭运行中的会话？', risk: '断开连接可能会中断正在运行的任务。',
  endsSession: '断开连接会结束此会话。', stops: '断开连接会结束 Shell。', safe: '断开后宿主会保留会话。',
  failedClose: '未能关闭', closeAll: '关闭所有会话', dismiss: '关闭提示',
  idle: '未启动', connecting: '连接中', connected: '已连接', closing: '关闭中',
  disconnected: '已断开', exited: '已退出', failed: '连接失败', disposed: '已释放',
};
