import type { Dictionary } from '../types';

/**
 * 通用短语翻译表（多个页面共用的词条）。
 * key = 中文原文，value = 英文译文。
 * ⚠️ key 一律用引号包起来：中文原文里可能有 `…` 这类不能做标识符的字符。
 */
export const commonEn: Dictionary = {
  '保存': 'Save',
  '取消': 'Cancel',
  '删除': 'Delete',
  '编辑': 'Edit',
  '确定': 'Confirm',
  '上一步': 'Back',
  '下一步': 'Next',
  '提交': 'Submit',
  '搜索': 'Search',
  '刷新': 'Refresh',
  '复制': 'Copy',
  '已复制': 'Copied',
  '下载': 'Download',
  '上传': 'Upload',
  '移除': 'Remove',
  '测试连接': 'Test connection',
  '重试': 'Retry',
  '关闭': 'Close',
  '退出': 'Exit',
  '登录': 'Log in',
  '创建': 'Create',
  '更新': 'Update',
  '详情': 'Details',
  '加载中…': 'Loading…',
  '暂无数据': 'No data',
  '已保存': 'Saved',
  '操作失败': 'Operation failed',
  '是': 'Yes',
  '否': 'No',
  '启用': 'Enable',
  '已启用': 'Enabled',
  '停用': 'Disable',
  '已停用': 'Disabled',
  '访客': 'Visitor',
  '客服': 'Agent',
  '系统': 'System',
  '语言': 'Language',

  // 登录页
  'WaaChat 客服中心': 'WaaChat Support Center',
  '登录多站点实时客服工作台与管理后台': 'Sign in to the multi-site support desk and admin console',
  '登录失败': 'Sign-in failed',
  '登录中…': 'Signing in…',
  '登录工作台': 'Sign in to the desk',
};
