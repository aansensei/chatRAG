import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { flushSync } from "react-dom";
import {
  Paperclip,
  Image as ImageIcon,
  KeyRound,
  Monitor,
  ArrowUp,
  ArrowRight,
  ArrowDown,
  Plus,
  Search,
  FileText,
  X,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Database,
  BookOpen,
  BarChart3,
  Shield,
  Upload,
  FolderOpen,
  CheckCircle,
  AlertCircle,
  Loader,
  RefreshCw,
  Copy,
  Check,
  Trash2,
  Table2,
  FileType2,
  Cpu,
  Pencil,
  Square,
  Settings,
  Eye,
  EyeOff,
  X as XIcon,
  Globe,
  ExternalLink,
  RotateCcw,
  LayoutTemplate,
  Star,
  LogOut,
  Users,
  ListChecks,
  Clock,
  Send,
  Inbox,
  ThumbsUp,
  ThumbsDown,
  Zap,
  Gauge,
  Brain,
  Languages,
  MessageSquare,
  Menu,
  Bookmark,
} from "lucide-react";
import { Logo, LogoIcon } from "./components/Logo";
import { WaitingIndicator } from "./components/WaitingIndicator";
import { SourceDrawer } from "./components/SourceDrawer";
import { ChatImageStrip, draftPreview } from "./components/ChatImageStrip";
import { ChangePasswordScreen } from "./components/ChangePasswordScreen";
import { SessionsPanel } from "./components/SessionsPanel";
import { AdminAccountTools, ResetCodeDialog } from "./components/AdminAccountTools";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";
import {
  filesFromClipboard,
  imageErrorText,
  imageFilesFromList,
  parseChatErrorDetail,
  payloadImages,
  persistImageMarkers,
  readFileAsChatImage,
  stripChatImagesForStorage,
  visionBlocksSend,
  type ChatImageDraft,
  type ChatImageMarker,
  type ImageErrorCode,
  type VisionCapability,
} from "./chatImages";
import {
  AUTH_TOKEN_KEY as SESSION_TOKEN_KEY,
  isPasswordConfirmRequest,
  shouldForceRelogin,
} from "./authSession";

type Toast = { id: string; msg: string; type: "success" | "error" | "info" };

type Lang = "vi" | "en" | "zh" | "ja";

const AUTH_TOKEN_KEY = SESSION_TOKEN_KEY;
const AUTH_USER_KEY = "chatrag_auth_user";
const AUTH_EXPIRED_EVENT = "chatrag:auth-expired";

// All backend API calls in this app hit relative paths under these prefixes, patching
// fetch once here means every existing and future call site automatically gets the
// Authorization header, instead of threading it through ~20 scattered call sites.
// Guarded so importing this module outside a browser (e.g. the vitest unit tests) doesn't crash.
if (typeof window !== "undefined") {
  const _rawFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const isProtectedApi = /^\/(chat|ingest|memory|metrics|auth)(\/|$|\?)/.test(url);
    if (!isProtectedApi) return _rawFetch(input, init);
    const method = (init.method || (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET")).toUpperCase();
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return _rawFetch(input, { ...init, headers }).then(async (res) => {
      if (res.status !== 401) return res;
      let detail: unknown;
      if (isPasswordConfirmRequest(url, method)) {
        try { detail = (await res.clone().json())?.detail; } catch { detail = undefined; }
      }
      if (shouldForceRelogin(url, res.status, method, detail)) {
        localStorage.removeItem(AUTH_TOKEN_KEY);
        localStorage.removeItem(AUTH_USER_KEY);
        window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
      }
      return res;
    });
  };
}

export const UI_STRINGS = {
  vi: {
    knowledgeBase: "Kho tài liệu",
    kbDocs: (n: number) => `${n} tài liệu`,
    memory: "Bộ nhớ",
    memoryItems: (n: number) => `${n} mục`,
    clearData: "Xóa dữ liệu & đặt lại",
    today: "Hôm nay",
    thisWeek: "7 ngày trước",
    older: "Cũ hơn",
    pinned: "Đã ghim",
    webSearchSuggestion: "Ciel cảm thấy thông tin nội bộ chưa đủ chắc chắn cho câu hỏi này, tham khảo thêm nguồn từ web có thể sẽ hữu ích. Bạn có muốn Ciel tìm trên web không?",
    webSearchSuggestionYes: "Có",
    webSearchSuggestionNo: "Không",
    webSearchSuggestionConfirmed: "Đang tìm kiếm trên web…",
    webSearchSuggestionDeclined: "Đã bỏ qua tìm kiếm web",
    deleteConfirmTitle: "Xóa chat này?",
    deleteConfirmDesc: "Hành động này không thể hoàn tác. Lịch sử và ghi nhớ sẽ bị xóa vĩnh viễn.",
    deleteBtn: "Xóa",
    cancelBtn: "Hủy",
    language: "Ngôn ngữ",
    newChat: "Chat mới",
    globalMemory: (n: number) => `Kinh nghiệm (${n})`,
    chatMemory: "Chat này",
    noFiles: "Không có tài liệu",
    uploadFiles: "Tải lên tệp",
    syncFolder: "Đồng bộ thư mục",
    syncing: (done: number, total: number) => `Đồng bộ ${done}/${total}...`,
    sensitivityLabel: "Mức độ bảo mật",
    sensitivityPublic: "Công khai",
    sensitivityInternal: "Nội bộ",
    sensitivityConfidential: "Bảo mật",
    sensitivitySecret: "Tuyệt mật",
    duplicateTitle: "Tài liệu trùng lặp",
    duplicateDesc: (n: number) => `${n} tệp đã tồn tại trong thư mục này (nội dung giống hệt). Bỏ qua hay vẫn upload thêm bản mới?`,
    duplicateUploadAnyway: "Vẫn upload",
    duplicateSkipAll: "Bỏ qua",
    addToExisting: "Thêm vào thư mục có sẵn",
    createNewFolder: "Tạo thư mục mới",
    selectTargetFolder: "Chọn thư mục đích",
    back: "← Trở lại",
    noFoldersYet: "Chưa có thư mục nào.",
    uploadTo: (name: string) => `Tải vào "${name}"`,
    selectFolderFirst: "Chọn thư mục trước",
    nameThisFolder: "Đặt tên thư mục",
    filesWillUpload: (n: number) => `${n} tệp sẽ được tải lên`,
    multiSyncTitle: "Phát hiện nhiều thư mục con",
    multiSyncDesc: (n: number) => `Sẽ tạo ${n} thư mục riêng trong kho tài liệu, mỗi thư mục con tương ứng 1 thư mục:`,
    multiSyncFileCount: (n: number) => `${n} tệp`,
    multiSyncConfirmBtn: "Tạo tất cả",
    folderNamePlaceholder: "Tên thư mục...",
    cancel: "Hủy",
    upload: "Tải lên",
    stepWebSearch: (q: string) => `Đang tìm web: "${q}"`,
    stepEmbedding: (q: string) => `Đang phân tích: "${q}"`,
    stepSearching: (q: string) => `Tìm tài liệu về "${q}"`,
    stepFiltering: "Đọc và lọc các đoạn liên quan…",
    stepGenerating: "Đang soạn câu trả lời…",
    chatPlaceholder: "Hỏi Ciel bất cứ điều gì…",
    webPlaceholder: "Hỏi Ciel, sẽ tự tìm web…",
    chatConversation: "Hội thoại",
    chatNotes: "Ghi chú",
    activeChatBadge: "Đang mở",
    noteCount: (n: number) => `${n} ghi chú`,
    noChatsForNotes: "Chưa có chat nào. Bắt đầu trò chuyện để tạo ghi chú.",
    noQuestionsYet: "Chưa có câu hỏi nào.",
    noNotesYet: "Chưa có ghi chú.",
    addNotePlaceholder: "Thêm ghi chú...",
    addBtn: "Thêm",
    clearNotesTitle: "Xóa toàn bộ ghi chú",
    exportBtn: "Xuất",
    exportTitle: "Xuất hội thoại",
    exportFormatTxt: "Văn bản",
    exportFormatMd: "Markdown",
    exportFormatDocx: "Word",
    exportFormatJson: "JSON",
    exportedToast: (name: string) => `Đã xuất "${name}"`,
    tableColItem: "Mục",
    tableColContent: "Nội dung",
    sourceMatch: "khớp với nguồn",
    sourceMatchBar: "Khớp với câu trả lời",
    sourceMatchHint: "Phần con số, tên và ý trong câu trả lời có thật trong tài liệu được trích",
    noAnswerReturned: "Không nhận được phản hồi từ model, thử lại hoặc đổi sang model khác.",
    feedbackGoodTitle: "Câu trả lời hữu ích",
    feedbackBadTitle: "Câu trả lời chưa tốt",
    effortFast: "Nhanh",
    effortBalanced: "Trung bình",
    effortReasoning: "Suy luận",
    effortFastTitle: "Trả lời nhanh nhất, bỏ qua các bước phân tích sâu",
    effortBalancedTitle: "Cân bằng tốc độ và độ chính xác (mặc định)",
    effortReasoningTitle: "Phân tích kỹ hơn, đối chiếu nhiều nguồn, chậm hơn",
    promptTemplatesBtn: "Mẫu prompt có sẵn",
    promptTemplatesHeader: "Mẫu prompt",
    deleteTemplateTitle: "Xóa mẫu",
    pinTemplateTitle: "Ghim mẫu",
    unpinTemplateTitle: "Bỏ ghim",
    templateSearchPlaceholder: "Tìm mẫu prompt...",
    templateNoResults: "Không tìm thấy mẫu nào",
    templateNamePlaceholder: "Tên mẫu...",
    templatePromptPlaceholder: "Nội dung prompt...",
    templatePlaceholderHint: "Mẹo: dùng [chỗ cần điền] trong prompt, khi chèn mẫu, phần này sẽ tự bôi đen để bạn gõ đè lên.",
    saveBtn: "Lưu",
    addTemplateBtn: "Thêm mẫu mới",
    regenerateTitle: "Trả lời lại với model đang chọn",
    regenerateBtn: "Thử lại",
    regenerateWithModelTitle: "Thử lại với model khác",
    regenerateModelMenuHeader: "Chọn model để thử lại",
    stopBtn: "Dừng",
    memoryExamplePlaceholder: "VD: Tôi tên Phong, làm AI engineer...",
    copyBtn: "Sao chép",
    copiedBtn: "Đã chép",
    editPromptTitle: "Chỉnh sửa câu lệnh",
    editSendBtn: "Gửi",
    editCancelBtn: "Hủy",
    useAndSendTitle: "Dùng và gửi ngay",
    editTemplateTitle: "Sửa mẫu",
    txCharCount: (n: number) => `${n} ký tự`,
    txCtrlEnterHint: "Ctrl+Enter để dịch nhanh",
    txTranslateBtn: "Dịch ngay →",
    txTranslating: "Đang dịch…",
    txProgressLabel: (p: number) => `Đang dịch… ${p}%`,
    txDoneLabel: "✓ Hoàn tất",
    txErrorLabel: "Lỗi",
    txResetBtn: "Làm mới",
    txResidualWarning: (n: number) => `Bản dịch còn sót ${n} ký tự Hán/Nhật chưa dịch, dấu hiệu model chưa xử lý hết văn bản khó. Thử lại với model mạnh hơn (Claude, Gemini 2.5) để có kết quả sạch.`,
    txEmptyPlaceholder: "Bản dịch sẽ hiển thị ở đây",
    txNoApiKey: (provider: string) => `Chưa có API Key cho ${provider}. Vào ⚙ Model → nhập key, hoặc set ${provider.toUpperCase()}_API_KEY trong .env`,
    txJapaneseLabel: "Nhật",
    txVietnameseLabel: "Việt",
    txViaProvider: (provider: string, isEnv: boolean) => `qua ${provider}${isEnv ? " (env)" : ""}`,
    selectApiProvider: "Chọn API Provider",
    enterApiKeyFor: (label: string) => `Nhập API Key cho ${label}:`,
    pleaseEnterApiKey: "Vui lòng nhập API key",
    saveAndContinue: "Lưu & Tiếp tục",
    getKeyAt: "Lấy key tại",
    loadingDots: "Đang tải...",
    connectedLabel: "đã kết nối",
    changeApiKey: "Thay đổi API Key",
    notInstalledLabel: "⚠ Chưa cài",
    chatModeLabel: "Chat",
    translateModeLabel: "Dịch JP",
    loginTitle: "Đăng nhập chatRAG",
    loginSubtitle: "Dùng tài khoản được cấp để tiếp tục",
    loginEmailPlaceholder: "Email",
    loginPasswordPlaceholder: "Mật khẩu",
    loginBtn: "Đăng nhập",
    loginLoading: "Đang đăng nhập...",
    loginGenericError: "Đăng nhập thất bại. Kiểm tra lại kết nối.",
    logoutBtn: "Đăng xuất",
    clearDataConfirmTitle: "Xóa toàn bộ dữ liệu?",
    clearDataConfirmDesc: "Toàn bộ chat, cài đặt và API key đã lưu trên trình duyệt này sẽ bị xóa vĩnh viễn. Nhập mật khẩu để xác nhận.",
    clearDataPasswordPlaceholder: "Nhập mật khẩu để xác nhận",
    clearDataWrongPassword: "Mật khẩu không đúng",
    clearDataConfirmBtn: "Xóa vĩnh viễn",
    kbDeleteConfirmTitle: "Xác nhận xóa khỏi Knowledge Base?",
    kbDeleteConfirmDesc: "Hành động này không thể hoàn tác và ảnh hưởng đến toàn bộ công ty. Nhập mật khẩu admin để xác nhận.",
    kbDeleteConfirmBtn: "Xóa vĩnh viễn",
    userMgmtBtn: "Quản lý người dùng",
    userMgmtTitle: "Quản lý người dùng",
    auditBtn: "Nhật ký & Thống kê",
    auditTitle: "Nhật ký & Thống kê sử dụng",
    auditTotalQueries: "Tổng câu hỏi",
    auditAvgLatency: "Độ trễ trung bình",
    auditErrors: "Lỗi",
    auditByModel: "Theo model",
    auditByUser: "Theo người dùng",
    auditLogHeading: "Nhật ký chi tiết",
    auditNoData: "Chưa có dữ liệu",
    auditFilterPlaceholder: "Lọc theo email...",
    auditDocsCount: (n: number) => `${n} tài liệu`,
    userMgmtGenericError: "Có lỗi xảy ra. Thử lại sau.",
    userMgmtRoleUser: "Người dùng",
    userMgmtRoleAdmin: "Admin",
    userMgmtAddBtn: "Thêm người dùng",
    userMgmtYouLabel: "Bạn",
    userMgmtDeleteConfirmTitle: "Xóa tài khoản này?",
    userMgmtDeleteConfirmDesc: "Người dùng sẽ không thể đăng nhập lại được nữa.",
    userMgmtNoDepartment: "Chưa gán phòng ban",
    userMgmtExpiryLabel: "Ngày hết hạn",
    userMgmtExpiryNone: "Không giới hạn",
    userMgmtExpiryExpired: "Đã hết hạn",
    userMgmtExpiryClearTitle: "Xóa ngày hết hạn (không giới hạn)",

    searchChats: "Tìm chat…",
    selectChats: "Chọn nhiều chat",
    noChatsYet: "Chưa có chat nào",
    pinChat: "Ghim",
    unpinChat: "Bỏ ghim",
    deleteChat: "Xóa",
    selectedCount: (n: number) => `${n} đã chọn`,
    clearSelection: "Bỏ chọn",
    deleteSelected: "Xóa đã chọn",
    renameRequests: "Yêu cầu đổi tên",
    newFolder: "Thư mục mới",
    refreshKb: "Làm mới kho tài liệu",
    confirmDeleteFolder: "Xóa cả thư mục?",
    yes: "Có",
    no: "Không",
    renameFolder: "Đổi tên thư mục",
    deleteFolder: "Xóa thư mục",
    webSourcesLabel: "Nguồn từ web",
    moreSources: (n: number) => `${n} nguồn nữa`,
    collapseSources: "Thu gọn",
    readingFile: (name: string) => `Đang đọc ${name}`,
    retrievedExcerpt: "Đoạn trích",
    openFullDocument: "Mở toàn bộ tài liệu",
    copyExcerpt: "Sao chép",
    copiedExcerpt: "Đã chép",
    pageLabel: (n: number) => `Trang ${n}`,
    disclaimer: "Ciel có thể sai. Hãy đối chiếu với tài liệu nội bộ.",
    copyright: "Copyright © aansensei",
    searchFiles: "Tìm tệp…",
    emptyFolder: "Thư mục trống",
    download: "Tải xuống",
    dropToIngest: "Thả PDF hoặc ảnh để đưa vào kho tài liệu",
    uploadingFile: (name: string) => `Đang tải "${name}"…`,
    uploadFailed: (name: string) => `Không tải được "${name}". Thử lại.`,
    profile: "Hồ sơ",
    readingUrl: "Đang đọc",
    readingUrlDone: "Đã đọc",
    newNamePlaceholder: "Tên mới…",
    reasonPlaceholder: "Nhập lý do…",
    folderNamePrompt: "Tên thư mục…",
    jpPastePlaceholder: "Dán văn bản tiếng Nhật vào đây…",
    hybridLabel: "Kết hợp",
    showPassword: "Hiện mật khẩu",
    hidePassword: "Ẩn mật khẩu",
    openSidebar: "Mở thanh bên",
    closeSidebar: "Đóng thanh bên",
    closePanel: "Đóng",
    sendMessage: "Gửi",
    attachFile: "Đính kèm tệp vào kho tài liệu",
    scrollToBottom: "Xuống cuối hội thoại",
    emptyKbHint: "Tải tệp lên để bắt đầu hỏi.",
    retryHint: "Thử lại, hoặc chọn model khác.",
    typewriterPhrases: ["Hỏi về tài liệu nội bộ", "Tìm điều khoản trong hợp đồng", "Đối chiếu chính sách với nguồn"],
    emptyStateTitle: "Hỏi Ciel về tài liệu nội bộ",
    webSearchOn: "Tắt tìm web",
    webSearchOff: "Bật tìm web",
    filesCount: (n: number) => `${n} tệp`,
    loginWrongCredentials: "Sai email hoặc mật khẩu",
    requestRename: "Yêu cầu đổi tên",
    requestDeleteFolder: "Gửi yêu cầu xóa cả thư mục",
    requestDeleteFile: "Gửi yêu cầu xóa",
    renameEntireFolder: "Đổi tên cả thư mục",
    deleteEntireFolder: "Xóa cả thư mục",
    deleteFolderConfirm: "Xóa?",
    deleteFolderGroupConfirm: "Xóa cả?",
    moveToFolder: "Chuyển vào thư mục",
    moveToPlaceholder: "Chuyển tới…",
    deleteFile: "Xóa tệp",
    deleteDocument: "Xóa tài liệu",
    viewDocument: "Xem",
    reupload: "Tải lại",
    relinked: (name: string) => `Đã gắn lại "${name}"`,
    reuploadFailed: "Tải lại thất bại",
    fileMissing: "thiếu tệp",
    noFile: "không có tệp",
    chunksLabel: (n: number) => `${n} đoạn`,
    cancelJob: "Hủy",
    jobStuck: "Bị treo? Hãy hủy",
    jobQueued: "Đang chờ",
    jobExtracting: "Đang trích xuất văn bản…",
    jobChunking: "Đang chia đoạn…",
    jobEmbedding: "Đang tạo embedding…",
    jobCompleted: "Sẵn sàng",
    jobFailed: "Thất bại",
    cannotPreview: "Không thể xem trực tiếp. Hãy tải về để mở.",
    downloadFile: (name: string) => `Tải xuống ${name}`,
    searchChatsBtn: "Tìm chat",
    clearJpInput: "Xóa văn bản tiếng Nhật",
    editPromptAria: "Sửa câu hỏi",
    summaryHeading: "Ghi chú tóm tắt",
    summaryLoading: "Đang tóm tắt tài liệu…",
    summaryError: "Không thể tạo tóm tắt lúc này.",
    newFolderBadge: "mới",
    adminNoDept: "Admin không cần gán phòng ban để có quyền",
    deptHeadTitle: "Trưởng phòng ban duyệt yêu cầu thêm hoặc xóa tài liệu trong phòng ban này",
    duplicateSkipped: (name: string) => `"${name}" đã tồn tại trong thư mục này. Đã bỏ qua.`,
    uploadFailedShort: (name: string) => `Không tải được "${name}"`,
    uploadingShort: (name: string) => `Đang tải "${name}"…`,
    deptHeadShort: "TP",
    allFolders: "Tất cả thư mục",
    translatorTitle: "Dịch tiếng Nhật",
    translatorPair: "JP sang VN",
    memoryHint: "Ciel sẽ luôn nhớ những điều này trong mọi cuộc trò chuyện. Có thể dán prompt dài.",
    kbBrowserCounts: (docs: number, folders: number) => `${docs} tài liệu · ${folders} thư mục`,
    pendingRequests: "Yêu cầu chờ duyệt",
    noRequests: "Không có yêu cầu nào",
    deleteDocRequest: "Xóa tài liệu:",
    deleteFolderRequest: "Xóa cả thư mục:",
    addDocRequest: "Thêm tài liệu:",
    pendingStatus: "Chờ duyệt",
    approvedStatus: "Đã duyệt",
    rejectedStatus: "Từ chối",
    rejectReasonLabel: "Lý do từ chối",
    rejectReasonShown: (reason: string) => `Lý do: ${reason}`,
    confirmDeleteAll: (name: string) => `Chắc chắn xóa toàn bộ tài liệu trong "${name}"? Không thể hoàn tác trừ khi còn file gốc.`,
    confirmDeleteAllBtn: "Có, xóa hết",
    approveBtn: "Duyệt",
    rejectBtn: "Từ chối",
    sendRequestBtn: "Gửi yêu cầu",
    renameRequestTitle: (name: string) => `Yêu cầu đổi tên "${name}"`,
    renameRequestHint: "Admin hoặc Ban Giám đốc sẽ xem và duyệt yêu cầu này.",
    requestSentRename: (name: string) => `Đã gửi yêu cầu đổi tên "${name}", chờ admin duyệt`,
    requestSentDelete: (name: string) => `Đã gửi yêu cầu xóa "${name}", chờ duyệt`,
    requestFailed: "Gửi yêu cầu thất bại",
    requestApproved: "Đã duyệt yêu cầu",
    requestApproveFailed: "Duyệt yêu cầu thất bại",
    requestRejected: "Đã từ chối yêu cầu",
    requestRejectFailed: "Từ chối yêu cầu thất bại",
    sensitivityUpdateFailed: "Không thể đổi mức độ bảo mật",
    memorySaveFailed: "Không thể lưu bộ nhớ",
    feedbackSaveFailed: "Không lưu được phản hồi",
    deptHeadCheckbox: "Trưởng phòng ban, duyệt yêu cầu thêm hoặc xóa tài liệu trong phòng",
    viaEnv: "qua .env",
    foldersSelected: (n: number) => `${n} thư mục đã chọn`,
    backToAllFolders: "Tất cả thư mục",
    exportSources: "Nguồn",
    exportYou: "Bạn",
    attachImage: "Hỏi về một ảnh",
    removeImage: "Gỡ ảnh",
    imageAttached: "Ảnh đính kèm",
    imageAttachedReload: "Ảnh đã gửi. Ảnh thu nhỏ chỉ hiện trong phiên này.",
    dropImageToAsk: "Thả ảnh vào ô hỏi để hỏi Ciel",
    imageModelCannotSee: "Model đang chọn không đọc được ảnh. Chọn model khác hoặc gỡ ảnh rồi gửi lại.",
    imageInvalid: "Không đọc được ảnh đính kèm. Gửi tệp PNG, JPEG hoặc WebP.",
    imageTypeNotAllowed: "Chỉ nhận ảnh PNG, JPEG hoặc WebP.",
    imageTooLarge: "Mỗi ảnh tối đa 4 MB.",
    imageTooMany: "Mỗi câu hỏi tối đa 4 ảnh.",
    imageWebpNotSupported: "Model đang chọn không nhận ảnh WebP. Gửi PNG hoặc JPEG, hoặc chọn model khác.",
    imageCapabilityUnknown: "Không kiểm tra được model có đọc ảnh hay không. Ảnh vẫn được giữ lại.",
    imageSendFailed: "Không gửi được ảnh. Thử lại.",
    imageHint: "Ảnh này dùng để hỏi, không đưa vào kho tài liệu.",
    forgotPassword: "Quên mật khẩu",
    resetTitle: "Đặt lại mật khẩu",
    resetSubtitle: "Nhập email, mã admin đã cấp và mật khẩu mới.",
    resetCodePlaceholder: "Mã đặt lại",
    resetNewPasswordPlaceholder: "Mật khẩu mới",
    resetConfirmPlaceholder: "Nhập lại mật khẩu mới",
    resetBtn: "Đặt lại mật khẩu",
    resetLoading: "Đang đặt lại...",
    resetSuccess: "Mật khẩu đã đổi. Đăng nhập lại bằng mật khẩu mới.",
    resetInvalid: "Mã không đúng hoặc đã hết hạn.",
    resetTooMany: "Thử quá nhiều lần. Đợi 15 phút rồi thử lại.",
    resetFailed: "Không đặt lại được mật khẩu. Thử lại.",
    backToLogin: "Quay lại đăng nhập",
    changePasswordTitle: "Đổi mật khẩu",
    changePasswordSubtitle: "Nhập mật khẩu hiện tại và mật khẩu mới.",
    changePasswordForced: "Tài khoản này phải đổi mật khẩu trước khi dùng Ciel.",
    currentPassword: "Mật khẩu hiện tại",
    newPassword: "Mật khẩu mới",
    confirmPassword: "Nhập lại mật khẩu mới",
    changePasswordBtn: "Đổi mật khẩu",
    changePasswordLoading: "Đang đổi...",
    changePasswordSuccess: "Đã đổi mật khẩu.",
    changePasswordMismatch: "Hai mật khẩu mới không khớp.",
    changePasswordTooShort: "Mật khẩu phải có ít nhất 8 ký tự.",
    changePasswordWrong: "Mật khẩu hiện tại không đúng.",
    changePasswordFailed: "Không đổi được mật khẩu. Thử lại.",
    passwordMinHint: "Mật khẩu mới cần ít nhất 8 ký tự.",
    sessionsBtn: "Phiên đăng nhập",
    sessionsTitle: "Thiết bị đã đăng nhập",
    sessionsLastActivity: "Hoạt động gần nhất",
    sessionsCurrent: "Thiết bị này",
    sessionsEnd: "Kết thúc",
    sessionsEndOthers: "Kết thúc các phiên khác",
    sessionsEndAll: "Kết thúc mọi phiên",
    sessionsEmpty: "Không có phiên nào.",
    sessionsLoading: "Đang tải phiên...",
    sessionsFailed: "Không tải được danh sách phiên.",
    generateResetCode: "Tạo mã đặt lại",
    resetCodeTitle: "Mã đặt lại mật khẩu",
    resetCodeHint: "Hiện mã này một lần. Đưa cho người dùng. Mã hết hạn sau 30 phút và chỉ dùng được một lần.",
    resetCodeExpires: "Hết hạn",
    copyResetCode: "Sao chép mã",
    resetCodeCopied: "Đã chép mã",
    resetCodeFailed: "Không tạo được mã. Thử lại.",
    csvImportTitle: "Nhập người dùng từ CSV",
    csvImportHint: "Cột bắt buộc: email, role, department. Xem trước lỗi từng dòng trước khi tạo tài khoản.",
    csvChooseFile: "Chọn tệp CSV",
    csvPreview: "Xem trước",
    csvConfirm: "Tạo tài khoản",
    csvLine: "Dòng",
    csvOk: "Hợp lệ",
    csvNoFile: "Chưa chọn tệp.",
    csvPreviewFailed: "Không xem trước được tệp CSV.",
    csvConfirmFailed: "Không tạo được tài khoản. Sửa lỗi rồi thử lại.",
    csvCreated: "Đã tạo tài khoản. Mật khẩu tạm chỉ hiện lần này.",
    csvTempPassword: "Mật khẩu tạm",
    csvDownloadPasswords: "Tải mật khẩu tạm",
    csvHeaderEmail: "Email",
    csvHeaderRole: "Vai trò",
    csvHeaderDepartment: "Phòng ban",
    csvHeaderErrors: "Lỗi",
    csvFileErrors: "Lỗi tệp",
    csvExportUsers: "Xuất danh sách người dùng",
    csvExportFailed: "Không xuất được danh sách.",
    imageOnlyQuestion: "Mô tả ảnh đính kèm.",
    generationStopped: "Đã dừng tạo câu trả lời.",
    generationStoppedEmpty: "Đã dừng trước khi có nội dung.",
    chatFailed: "Không kết nối được kho tài liệu. Hãy thử lại.",
    rateLimited: "Bạn gửi quá nhanh. Đợi một phút rồi thử lại.",
    moveFailed: "Không chuyển được tài liệu.",
    changePasswordSame: "Mật khẩu mới phải khác mật khẩu tạm.",
    csvErrEmailRequired: "Thiếu email",
    csvErrEmailInvalid: "Email không hợp lệ",
    csvErrEmailExists: "Email đã tồn tại",
    csvErrEmailDuplicated: "Email bị lặp trong file",
    csvErrRole: "Vai trò phải là admin hoặc user",
    csvErrDepartment: "Phòng ban không tồn tại",
    csvErrHeadValue: "is_department_head phải là true hoặc false",
    csvErrHeadNeedsDepartment: "Trưởng phòng phải có phòng ban",
    csvErrExpires: "expires_at phải là YYYY-MM-DD hoặc unix timestamp",
    csvErrNoHeader: "File không có dòng tiêu đề",
    csvErrMissingColumns: "Thiếu cột",
    csvErrNoRows: "File không có dòng dữ liệu",
    csvErrTooLarge: "File CSV quá lớn",
    csvErrTooManyRows: "File CSV có quá nhiều dòng",
  },
  en: {
    knowledgeBase: "Knowledge base",
    kbDocs: (n: number) => `${n} docs`,
    memory: "Memory",
    memoryItems: (n: number) => `${n} ${n === 1 ? "item" : "items"}`,
    clearData: "Clear all data & reset",
    today: "Today",
    thisWeek: "Previous 7 days",
    older: "Older",
    pinned: "Pinned",
    webSearchSuggestion: "Ciel feels the internal documents may not be enough to confidently answer this, checking the web could help. Want Ciel to search online?",
    webSearchSuggestionYes: "Yes",
    webSearchSuggestionNo: "No",
    webSearchSuggestionConfirmed: "Searching the web…",
    webSearchSuggestionDeclined: "Web search skipped",
    deleteConfirmTitle: "Delete this chat?",
    deleteConfirmDesc: "This cannot be undone. Chat history and notes will be permanently deleted.",
    deleteBtn: "Delete",
    cancelBtn: "Cancel",
    language: "Language",
    newChat: "New Chat",
    globalMemory: (n: number) => `Experience (${n})`,
    chatMemory: "This chat",
    noFiles: "No files yet",
    uploadFiles: "Upload files",
    syncFolder: "Sync folder",
    syncing: (done: number, total: number) => `Syncing ${done}/${total}...`,
    sensitivityLabel: "Sensitivity",
    sensitivityPublic: "Public",
    sensitivityInternal: "Internal",
    sensitivityConfidential: "Confidential",
    sensitivitySecret: "Secret",
    duplicateTitle: "Duplicate documents",
    duplicateDesc: (n: number) => `${n} file${n === 1 ? "" : "s"} already exist in this folder with identical content. Skip them or upload anyway?`,
    duplicateUploadAnyway: "Upload anyway",
    duplicateSkipAll: "Skip",
    addToExisting: "Add to existing folder",
    createNewFolder: "Create new folder",
    selectTargetFolder: "Select target folder",
    back: "← back",
    noFoldersYet: "No folders yet. Create one first.",
    uploadTo: (name: string) => `Upload to "${name}"`,
    selectFolderFirst: "Select a folder first",
    nameThisFolder: "Name this folder",
    filesWillUpload: (n: number) => `${n} file${n !== 1 ? "s" : ""} will be uploaded`,
    multiSyncTitle: "Multiple subfolders detected",
    multiSyncDesc: (n: number) => `${n} separate folders will be created in the knowledge base, one per subfolder:`,
    multiSyncFileCount: (n: number) => `${n} file${n !== 1 ? "s" : ""}`,
    multiSyncConfirmBtn: "Create all",
    folderNamePlaceholder: "Folder name...",
    cancel: "Cancel",
    upload: "Upload",
    stepWebSearch: (q: string) => `Searching web: "${q}"`,
    stepEmbedding: (q: string) => `Analyzing: "${q}"`,
    stepSearching: (q: string) => `Finding docs about "${q}"`,
    stepFiltering: "Evaluating relevance…",
    stepGenerating: "Generating answer…",
    chatPlaceholder: "Ask Ciel anything…",
    webPlaceholder: "Ask Ciel, will search the web…",
    chatConversation: "Conversation",
    chatNotes: "Notes",
    activeChatBadge: "Active",
    noteCount: (n: number) => `${n} ${n === 1 ? "note" : "notes"}`,
    noChatsForNotes: "No chats yet. Start a conversation to add notes.",
    noQuestionsYet: "No questions yet.",
    noNotesYet: "No notes yet.",
    addNotePlaceholder: "Add a note...",
    addBtn: "Add",
    clearNotesTitle: "Clear all notes",
    exportBtn: "Export",
    exportTitle: "Export chat",
    exportFormatTxt: "Text",
    exportFormatMd: "Markdown",
    exportFormatDocx: "Word",
    exportFormatJson: "JSON",
    exportedToast: (name: string) => `Exported "${name}"`,
    tableColItem: "Item",
    tableColContent: "Content",
    sourceMatch: "found in sources",
    sourceMatchBar: "Match with the answer",
    sourceMatchHint: "How much of the answer's figures, names and wording is really in the cited documents",
    noAnswerReturned: "No response from the model, try again or switch to a different model.",
    feedbackGoodTitle: "Good response",
    feedbackBadTitle: "Bad response",
    effortFast: "Fast",
    effortBalanced: "Balanced",
    effortReasoning: "Reasoning",
    effortFastTitle: "Fastest response, skips deeper analysis steps",
    effortBalancedTitle: "Balances speed and accuracy (default)",
    effortReasoningTitle: "Deeper analysis, cross-references sources, slower",
    promptTemplatesBtn: "Prompt templates",
    promptTemplatesHeader: "Templates",
    deleteTemplateTitle: "Delete template",
    pinTemplateTitle: "Pin template",
    unpinTemplateTitle: "Unpin",
    templateSearchPlaceholder: "Search templates...",
    templateNoResults: "No templates found",
    templateNamePlaceholder: "Template name...",
    templatePromptPlaceholder: "Prompt content...",
    templatePlaceholderHint: "Tip: use [fill-in text] in the prompt, it gets auto-selected when the template is inserted, so you can type right over it.",
    saveBtn: "Save",
    addTemplateBtn: "Add new template",
    regenerateTitle: "Regenerate with the currently selected model",
    regenerateBtn: "Retry",
    regenerateWithModelTitle: "Retry with a different model",
    regenerateModelMenuHeader: "Choose a model to retry with",
    stopBtn: "Stop",
    memoryExamplePlaceholder: "E.g. My name is Phong, I work as an AI engineer...",
    copyBtn: "Copy",
    copiedBtn: "Copied",
    editPromptTitle: "Edit prompt",
    editSendBtn: "Send",
    editCancelBtn: "Cancel",
    useAndSendTitle: "Use and send now",
    editTemplateTitle: "Edit template",
    txCharCount: (n: number) => `${n} chars`,
    txCtrlEnterHint: "Ctrl+Enter to translate",
    txTranslateBtn: "Translate →",
    txTranslating: "Translating…",
    txProgressLabel: (p: number) => `Translating… ${p}%`,
    txDoneLabel: "✓ Done",
    txErrorLabel: "Error",
    txResetBtn: "Reset",
    txResidualWarning: (n: number) => `The translation still has ${n} untranslated Han/Japanese character${n === 1 ? "" : "s"}, a sign the model struggled with the difficult text. Try a stronger model (Claude, Gemini 2.5) for a cleaner result.`,
    txEmptyPlaceholder: "Translation will appear here",
    txNoApiKey: (provider: string) => `No API key set for ${provider} yet. Go to ⚙ Model → enter a key, or set ${provider.toUpperCase()}_API_KEY in .env`,
    txJapaneseLabel: "Japanese",
    txVietnameseLabel: "Vietnamese",
    txViaProvider: (provider: string, isEnv: boolean) => `via ${provider}${isEnv ? " (env)" : ""}`,
    selectApiProvider: "Select API Provider",
    enterApiKeyFor: (label: string) => `Enter API Key for ${label}:`,
    pleaseEnterApiKey: "Please enter an API key",
    saveAndContinue: "Save & Continue",
    getKeyAt: "Get a key at",
    loadingDots: "loading...",
    connectedLabel: "connected",
    changeApiKey: "Change API Key",
    notInstalledLabel: "⚠ Not installed",
    chatModeLabel: "Chat",
    translateModeLabel: "JP Translate",
    loginTitle: "Log in to chatRAG",
    loginSubtitle: "Use your assigned account to continue",
    loginEmailPlaceholder: "Email",
    loginPasswordPlaceholder: "Password",
    loginBtn: "Log in",
    loginLoading: "Logging in...",
    loginGenericError: "Login failed. Check your connection.",
    logoutBtn: "Log out",
    clearDataConfirmTitle: "Clear all data?",
    clearDataConfirmDesc: "All chats, settings, and saved API keys on this browser will be permanently deleted. Enter your password to confirm.",
    clearDataPasswordPlaceholder: "Enter password to confirm",
    clearDataWrongPassword: "Incorrect password",
    clearDataConfirmBtn: "Delete permanently",
    kbDeleteConfirmTitle: "Delete from Knowledge Base?",
    kbDeleteConfirmDesc: "This cannot be undone and affects the whole company. Enter your admin password to confirm.",
    kbDeleteConfirmBtn: "Delete permanently",
    userMgmtBtn: "Manage users",
    userMgmtTitle: "Manage users",
    auditBtn: "Audit & Usage",
    auditTitle: "Usage Audit Log",
    auditTotalQueries: "Total queries",
    auditAvgLatency: "Avg latency",
    auditErrors: "Errors",
    auditByModel: "By model",
    auditByUser: "By user",
    auditLogHeading: "Detailed log",
    auditNoData: "No data yet",
    auditFilterPlaceholder: "Filter by email...",
    auditDocsCount: (n: number) => `${n} document${n === 1 ? "" : "s"}`,
    userMgmtGenericError: "Something went wrong. Try again.",
    userMgmtRoleUser: "User",
    userMgmtRoleAdmin: "Admin",
    userMgmtAddBtn: "Add user",
    userMgmtYouLabel: "You",
    userMgmtDeleteConfirmTitle: "Delete this account?",
    userMgmtDeleteConfirmDesc: "This user will no longer be able to log in.",
    userMgmtNoDepartment: "No department",
    userMgmtExpiryLabel: "Expiry date",
    userMgmtExpiryNone: "No expiry",
    userMgmtExpiryExpired: "Expired",
    userMgmtExpiryClearTitle: "Clear expiry date (no limit)",

    searchChats: "Search chats…",
    selectChats: "Select multiple chats",
    noChatsYet: "No chats yet",
    pinChat: "Pin",
    unpinChat: "Unpin",
    deleteChat: "Delete",
    selectedCount: (n: number) => `${n} selected`,
    clearSelection: "Clear selection",
    deleteSelected: "Delete selected",
    renameRequests: "Rename requests",
    newFolder: "New folder",
    refreshKb: "Refresh knowledge base",
    confirmDeleteFolder: "Delete the whole folder?",
    yes: "Yes",
    no: "No",
    renameFolder: "Rename folder",
    deleteFolder: "Delete folder",
    webSourcesLabel: "Web sources",
    moreSources: (n: number) => `${n} more`,
    collapseSources: "Collapse",
    readingFile: (name: string) => `Reading ${name}`,
    retrievedExcerpt: "Retrieved excerpt",
    openFullDocument: "Open full document",
    copyExcerpt: "Copy",
    copiedExcerpt: "Copied",
    pageLabel: (n: number) => `Page ${n}`,
    disclaimer: "Ciel can make mistakes. Check the internal documents.",
    copyright: "Copyright © aansensei",
    searchFiles: "Search files…",
    emptyFolder: "Empty folder",
    download: "Download",
    dropToIngest: "Drop a PDF or image to add it to the knowledge base",
    uploadingFile: (name: string) => `Uploading "${name}"…`,
    uploadFailed: (name: string) => `Could not upload "${name}". Try again.`,
    profile: "Profile",
    readingUrl: "Reading",
    readingUrlDone: "Read",
    newNamePlaceholder: "New name…",
    reasonPlaceholder: "Enter a reason…",
    folderNamePrompt: "Folder name…",
    jpPastePlaceholder: "Paste Japanese text here…",
    hybridLabel: "Hybrid",
    showPassword: "Show password",
    hidePassword: "Hide password",
    openSidebar: "Open sidebar",
    closeSidebar: "Close sidebar",
    closePanel: "Close",
    sendMessage: "Send",
    attachFile: "Attach a file to the knowledge base",
    scrollToBottom: "Scroll to the latest message",
    emptyKbHint: "Upload files to start asking.",
    retryHint: "Try again, or choose another model.",
    typewriterPhrases: ["Ask about internal documents", "Find a clause in a contract", "Check a policy against its source"],
    emptyStateTitle: "Ask Ciel about internal documents",
    webSearchOn: "Turn off web search",
    webSearchOff: "Turn on web search",
    filesCount: (n: number) => `${n} ${n === 1 ? "file" : "files"}`,
    loginWrongCredentials: "Wrong email or password",
    requestRename: "Request rename",
    requestDeleteFolder: "Request folder deletion",
    requestDeleteFile: "Request deletion",
    renameEntireFolder: "Rename entire folder",
    deleteEntireFolder: "Delete entire folder",
    deleteFolderConfirm: "Delete?",
    deleteFolderGroupConfirm: "Delete all?",
    moveToFolder: "Move to folder",
    moveToPlaceholder: "Move to…",
    deleteFile: "Delete file",
    deleteDocument: "Delete document",
    viewDocument: "View",
    reupload: "Re-upload",
    relinked: (name: string) => `Relinked "${name}"`,
    reuploadFailed: "Re-upload failed",
    fileMissing: "file missing",
    noFile: "no file",
    chunksLabel: (n: number) => `${n} ${n === 1 ? "chunk" : "chunks"}`,
    cancelJob: "Cancel",
    jobStuck: "Stuck? Try cancelling",
    jobQueued: "Queued",
    jobExtracting: "Extracting text…",
    jobChunking: "Chunking…",
    jobEmbedding: "Embedding…",
    jobCompleted: "Ready",
    jobFailed: "Failed",
    cannotPreview: "This file cannot be previewed. Download it to open.",
    downloadFile: (name: string) => `Download ${name}`,
    searchChatsBtn: "Search chats",
    clearJpInput: "Clear Japanese text",
    editPromptAria: "Edit question",
    summaryHeading: "Summary note",
    summaryLoading: "Summarizing document…",
    summaryError: "Could not generate a summary right now.",
    newFolderBadge: "new",
    adminNoDept: "Admins already have access without a department",
    deptHeadTitle: "Department head who approves add or delete requests in this department",
    duplicateSkipped: (name: string) => `"${name}" already exists in this folder. Skipped.`,
    uploadFailedShort: (name: string) => `Failed: "${name}"`,
    uploadingShort: (name: string) => `Uploading "${name}"…`,
    deptHeadShort: "Head",
    allFolders: "All folders",
    translatorTitle: "Japanese translator",
    translatorPair: "JP to VN",
    memoryHint: "Ciel will remember these in every conversation. Long prompts are fine.",
    kbBrowserCounts: (docs: number, folders: number) => `${docs} docs · ${folders} folders`,
    pendingRequests: "Pending requests",
    noRequests: "No requests",
    deleteDocRequest: "Delete document:",
    deleteFolderRequest: "Delete folder:",
    addDocRequest: "Add document:",
    pendingStatus: "Pending",
    approvedStatus: "Approved",
    rejectedStatus: "Rejected",
    rejectReasonLabel: "Rejection reason",
    rejectReasonShown: (reason: string) => `Reason: ${reason}`,
    confirmDeleteAll: (name: string) => `Delete every document in "${name}"? This cannot be undone unless the original files remain.`,
    confirmDeleteAllBtn: "Yes, delete all",
    approveBtn: "Approve",
    rejectBtn: "Reject",
    sendRequestBtn: "Send request",
    renameRequestTitle: (name: string) => `Rename request for "${name}"`,
    renameRequestHint: "An admin or the board will review this request.",
    requestSentRename: (name: string) => `Rename request for "${name}" sent. Waiting for an admin.`,
    requestSentDelete: (name: string) => `Delete request for "${name}" sent. Waiting for approval.`,
    requestFailed: "Could not send the request",
    requestApproved: "Request approved",
    requestApproveFailed: "Could not approve the request",
    requestRejected: "Request rejected",
    requestRejectFailed: "Could not reject the request",
    sensitivityUpdateFailed: "Could not change the sensitivity",
    memorySaveFailed: "Could not save the memory",
    feedbackSaveFailed: "Could not save feedback",
    deptHeadCheckbox: "Department head, approves add or delete requests in this department",
    viaEnv: "via .env",
    foldersSelected: (n: number) => `${n} folders selected`,
    backToAllFolders: "All folders",
    exportSources: "Sources",
    exportYou: "You",
    attachImage: "Ask about an image",
    removeImage: "Remove image",
    imageAttached: "Attached image",
    imageAttachedReload: "An image was sent. The thumbnail is kept only for this session.",
    dropImageToAsk: "Drop an image on the composer to ask Ciel",
    imageModelCannotSee: "The selected model cannot read images. Choose another model or remove the image before sending.",
    imageInvalid: "The attached image could not be read. Send a PNG, JPEG or WebP file.",
    imageTypeNotAllowed: "Only PNG, JPEG or WebP images are accepted.",
    imageTooLarge: "Each image can be at most 4 MB.",
    imageTooMany: "Each question can include at most 4 images.",
    imageWebpNotSupported: "The selected model does not accept WebP. Send PNG or JPEG, or choose another model.",
    imageCapabilityUnknown: "Could not check whether this model can read images. The image is still attached.",
    imageSendFailed: "The image could not be sent. Try again.",
    imageHint: "This image is for the question. It is not added to the knowledge base.",
    forgotPassword: "Forgot password",
    resetTitle: "Reset password",
    resetSubtitle: "Enter your email, the code an admin gave you, and a new password.",
    resetCodePlaceholder: "Reset code",
    resetNewPasswordPlaceholder: "New password",
    resetConfirmPlaceholder: "Confirm new password",
    resetBtn: "Reset password",
    resetLoading: "Resetting...",
    resetSuccess: "Password updated. Sign in with the new password.",
    resetInvalid: "The code is wrong or has expired.",
    resetTooMany: "Too many attempts. Wait 15 minutes and try again.",
    resetFailed: "The password could not be reset. Try again.",
    backToLogin: "Back to sign in",
    changePasswordTitle: "Change password",
    changePasswordSubtitle: "Enter the current password and a new password.",
    changePasswordForced: "This account must change its password before using Ciel.",
    currentPassword: "Current password",
    newPassword: "New password",
    confirmPassword: "Confirm new password",
    changePasswordBtn: "Change password",
    changePasswordLoading: "Changing...",
    changePasswordSuccess: "Password changed.",
    changePasswordMismatch: "The new passwords do not match.",
    changePasswordTooShort: "The password must be at least 8 characters.",
    changePasswordWrong: "The current password is wrong.",
    changePasswordFailed: "The password could not be changed. Try again.",
    passwordMinHint: "The new password needs at least 8 characters.",
    sessionsBtn: "Signed-in devices",
    sessionsTitle: "Signed-in devices",
    sessionsLastActivity: "Last activity",
    sessionsCurrent: "This device",
    sessionsEnd: "End",
    sessionsEndOthers: "End other sessions",
    sessionsEndAll: "End every session",
    sessionsEmpty: "No sessions to show.",
    sessionsLoading: "Loading sessions...",
    sessionsFailed: "Could not load sessions.",
    generateResetCode: "Create reset code",
    resetCodeTitle: "Password reset code",
    resetCodeHint: "This code is shown once. Give it to the user. It expires in 30 minutes and works only once.",
    resetCodeExpires: "Expires",
    copyResetCode: "Copy code",
    resetCodeCopied: "Code copied",
    resetCodeFailed: "Could not create a reset code. Try again.",
    csvImportTitle: "Import users from CSV",
    csvImportHint: "Required columns: email, role, department. Review row errors before any account is created.",
    csvChooseFile: "Choose CSV file",
    csvPreview: "Preview",
    csvConfirm: "Create accounts",
    csvLine: "Line",
    csvOk: "Ready",
    csvNoFile: "No file selected.",
    csvPreviewFailed: "Could not preview the CSV file.",
    csvConfirmFailed: "Could not create the accounts. Fix the errors and try again.",
    csvCreated: "Accounts created. Temporary passwords are shown only this once.",
    csvTempPassword: "Temporary password",
    csvDownloadPasswords: "Download temporary passwords",
    csvHeaderEmail: "Email",
    csvHeaderRole: "Role",
    csvHeaderDepartment: "Department",
    csvHeaderErrors: "Errors",
    csvFileErrors: "File errors",
    csvExportUsers: "Export user list",
    csvExportFailed: "Could not export the user list.",
    imageOnlyQuestion: "Describe the attached image.",
    generationStopped: "Generation stopped.",
    generationStoppedEmpty: "Generation stopped before any output.",
    chatFailed: "Could not reach the knowledge base. Please try again.",
    rateLimited: "Too many requests. Wait a minute, then try again.",
    moveFailed: "Could not move the document.",
    changePasswordSame: "The new password must differ from the temporary one.",
    csvErrEmailRequired: "Email is missing",
    csvErrEmailInvalid: "Email is not valid",
    csvErrEmailExists: "Email already exists",
    csvErrEmailDuplicated: "Email appears twice in the file",
    csvErrRole: "Role must be admin or user",
    csvErrDepartment: "Department does not exist",
    csvErrHeadValue: "is_department_head must be true or false",
    csvErrHeadNeedsDepartment: "A department head needs a department",
    csvErrExpires: "expires_at must be YYYY-MM-DD or a unix timestamp",
    csvErrNoHeader: "The file has no header row",
    csvErrMissingColumns: "Missing columns",
    csvErrNoRows: "The file has no data rows",
    csvErrTooLarge: "The CSV file is too large",
    csvErrTooManyRows: "The CSV file has too many rows",
  },
  zh: {
    knowledgeBase: "知识库",
    kbDocs: (n: number) => `${n} 个文档`,
    memory: "记忆",
    memoryItems: (n: number) => `${n} 条`,
    clearData: "清除所有数据并重置",
    today: "今天",
    thisWeek: "近 7 天",
    older: "更早",
    pinned: "已固定",
    webSearchSuggestion: "Ciel 认为内部文档可能不足以确定地回答此问题, 参考网络资料或许有帮助。需要 Ciel 联网搜索吗？",
    webSearchSuggestionYes: "需要",
    webSearchSuggestionNo: "不需要",
    webSearchSuggestionConfirmed: "正在联网搜索…",
    webSearchSuggestionDeclined: "已跳过联网搜索",
    deleteConfirmTitle: "删除此对话？",
    deleteConfirmDesc: "此操作无法撤销，聊天记录和笔记将被永久删除。",
    deleteBtn: "删除",
    cancelBtn: "取消",
    language: "语言",
    newChat: "新对话",
    globalMemory: (n: number) => `经验 (${n})`,
    chatMemory: "本对话",
    noFiles: "暂无文档",
    uploadFiles: "上传文件",
    syncFolder: "同步文件夹",
    syncing: (done: number, total: number) => `同步中 ${done}/${total}...`,
    sensitivityLabel: "保密级别",
    sensitivityPublic: "公开",
    sensitivityInternal: "内部",
    sensitivityConfidential: "机密",
    sensitivitySecret: "绝密",
    duplicateTitle: "重复文档",
    duplicateDesc: (n: number) => `此文件夹中已有 ${n} 个内容完全相同的文件。跳过还是仍然上传？`,
    duplicateUploadAnyway: "仍然上传",
    duplicateSkipAll: "跳过",
    addToExisting: "添加到已有文件夹",
    createNewFolder: "创建新文件夹",
    selectTargetFolder: "选择目标文件夹",
    back: "← 返回",
    noFoldersYet: "暂无文件夹，请先创建。",
    uploadTo: (name: string) => `上传到 "${name}"`,
    selectFolderFirst: "请先选择文件夹",
    nameThisFolder: "命名文件夹",
    filesWillUpload: (n: number) => `将上传 ${n} 个文件`,
    multiSyncTitle: "检测到多个子文件夹",
    multiSyncDesc: (n: number) => `将在知识库中创建 ${n} 个独立文件夹，每个子文件夹对应一个：`,
    multiSyncFileCount: (n: number) => `${n} 个文件`,
    multiSyncConfirmBtn: "全部创建",
    folderNamePlaceholder: "文件夹名称...",
    cancel: "取消",
    upload: "上传",
    stepWebSearch: (q: string) => `搜索网络: "${q}"`,
    stepEmbedding: (q: string) => `分析中: "${q}"`,
    stepSearching: (q: string) => `查找文档: "${q}"`,
    stepFiltering: "筛选相关内容…",
    stepGenerating: "生成回答…",
    chatPlaceholder: "向 Ciel 提问…",
    webPlaceholder: "向 Ciel 提问, 将自动搜索网络…",
    chatConversation: "对话",
    chatNotes: "笔记",
    activeChatBadge: "进行中",
    noteCount: (n: number) => `${n} 条笔记`,
    noChatsForNotes: "暂无对话。开始聊天以添加笔记。",
    noQuestionsYet: "暂无问题。",
    noNotesYet: "暂无笔记。",
    addNotePlaceholder: "添加笔记...",
    addBtn: "添加",
    clearNotesTitle: "清除全部笔记",
    exportBtn: "导出",
    exportTitle: "导出对话",
    exportFormatTxt: "文本",
    exportFormatMd: "Markdown",
    exportFormatDocx: "Word",
    exportFormatJson: "JSON",
    exportedToast: (name: string) => `已导出 "${name}"`,
    tableColItem: "项目",
    tableColContent: "内容",
    sourceMatch: "与来源相符",
    sourceMatchBar: "与回答的匹配度",
    sourceMatchHint: "回答中的数字、名称和内容在引用文档中的实际占比",
    noAnswerReturned: "模型未返回响应, 请重试或切换其他模型。",
    feedbackGoodTitle: "回答很有帮助",
    feedbackBadTitle: "回答不太好",
    effortFast: "快速",
    effortBalanced: "均衡",
    effortReasoning: "深度推理",
    effortFastTitle: "最快响应, 跳过深入分析步骤",
    effortBalancedTitle: "兼顾速度与准确性（默认）",
    effortReasoningTitle: "更深入分析，交叉核对多个来源, 速度较慢",
    promptTemplatesBtn: "提示词模板",
    promptTemplatesHeader: "模板",
    deleteTemplateTitle: "删除模板",
    pinTemplateTitle: "置顶模板",
    unpinTemplateTitle: "取消置顶",
    templateSearchPlaceholder: "搜索模板...",
    templateNoResults: "未找到相关模板",
    templateNamePlaceholder: "模板名称...",
    templatePromptPlaceholder: "提示词内容...",
    templatePlaceholderHint: "提示：在提示词中使用 [待填写内容], 插入模板时会自动选中该部分，方便直接输入替换。",
    saveBtn: "保存",
    addTemplateBtn: "添加新模板",
    regenerateTitle: "使用当前选择的模型重新回答",
    regenerateBtn: "重试",
    regenerateWithModelTitle: "使用其他模型重试",
    regenerateModelMenuHeader: "选择重试所用的模型",
    stopBtn: "停止",
    memoryExamplePlaceholder: "例：我叫阿峰，是一名 AI 工程师...",
    copyBtn: "复制",
    copiedBtn: "已复制",
    editPromptTitle: "编辑提示词",
    editSendBtn: "发送",
    editCancelBtn: "取消",
    useAndSendTitle: "使用并立即发送",
    editTemplateTitle: "编辑模板",
    txCharCount: (n: number) => `${n} 字符`,
    txCtrlEnterHint: "Ctrl+Enter 快速翻译",
    txTranslateBtn: "立即翻译 →",
    txTranslating: "翻译中…",
    txProgressLabel: (p: number) => `翻译中… ${p}%`,
    txDoneLabel: "✓ 完成",
    txErrorLabel: "错误",
    txResetBtn: "重置",
    txResidualWarning: (n: number) => `译文中仍有 ${n} 个未翻译的汉字/日文字符, 说明模型未能处理较难的文本。请尝试更强的模型（Claude、Gemini 2.5）以获得更干净的结果。`,
    txEmptyPlaceholder: "译文将显示在这里",
    txNoApiKey: (provider: string) => `尚未设置 ${provider} 的 API Key。请前往 ⚙ 模型 → 输入密钥，或在 .env 中设置 ${provider.toUpperCase()}_API_KEY`,
    txJapaneseLabel: "日语",
    txVietnameseLabel: "越南语",
    txViaProvider: (provider: string, isEnv: boolean) => `通过 ${provider}${isEnv ? " (env)" : ""}`,
    selectApiProvider: "选择 API 提供商",
    enterApiKeyFor: (label: string) => `输入 ${label} 的 API Key：`,
    pleaseEnterApiKey: "请输入 API Key",
    saveAndContinue: "保存并继续",
    getKeyAt: "获取密钥：",
    loadingDots: "加载中...",
    connectedLabel: "已连接",
    changeApiKey: "更改 API Key",
    notInstalledLabel: "⚠ 未安装",
    chatModeLabel: "聊天",
    translateModeLabel: "日语翻译",
    loginTitle: "登录 chatRAG",
    loginSubtitle: "使用分配的账号继续",
    loginEmailPlaceholder: "邮箱",
    loginPasswordPlaceholder: "密码",
    loginBtn: "登录",
    loginLoading: "登录中...",
    loginGenericError: "登录失败，请检查网络连接。",
    logoutBtn: "退出登录",
    clearDataConfirmTitle: "清除全部数据？",
    clearDataConfirmDesc: "此浏览器上保存的所有聊天记录、设置和 API 密钥将被永久删除。请输入密码以确认。",
    clearDataPasswordPlaceholder: "输入密码以确认",
    clearDataWrongPassword: "密码不正确",
    clearDataConfirmBtn: "永久删除",
    kbDeleteConfirmTitle: "确认从知识库中删除？",
    kbDeleteConfirmDesc: "此操作无法撤销，将影响整个公司。请输入管理员密码以确认。",
    kbDeleteConfirmBtn: "永久删除",
    userMgmtBtn: "用户管理",
    userMgmtTitle: "用户管理",
    auditBtn: "审计与用量",
    auditTitle: "使用审计日志",
    auditTotalQueries: "总查询数",
    auditAvgLatency: "平均延迟",
    auditErrors: "错误数",
    auditByModel: "按模型",
    auditByUser: "按用户",
    auditLogHeading: "详细日志",
    auditNoData: "暂无数据",
    auditFilterPlaceholder: "按邮箱筛选...",
    auditDocsCount: (n: number) => `${n} 个文档`,
    userMgmtGenericError: "出错了，请重试。",
    userMgmtRoleUser: "普通用户",
    userMgmtRoleAdmin: "管理员",
    userMgmtAddBtn: "添加用户",
    userMgmtYouLabel: "你",
    userMgmtDeleteConfirmTitle: "删除此账户？",
    userMgmtDeleteConfirmDesc: "该用户将无法再登录。",
    userMgmtNoDepartment: "未分配部门",
    userMgmtExpiryLabel: "到期日期",
    userMgmtExpiryNone: "无限制",
    userMgmtExpiryExpired: "已过期",
    userMgmtExpiryClearTitle: "清除到期日期（无限制）",

    searchChats: "搜索对话…",
    selectChats: "多选对话",
    noChatsYet: "暂无对话",
    pinChat: "固定",
    unpinChat: "取消固定",
    deleteChat: "删除",
    selectedCount: (n: number) => `已选 ${n} 项`,
    clearSelection: "取消选择",
    deleteSelected: "删除所选",
    renameRequests: "重命名请求",
    newFolder: "新建文件夹",
    refreshKb: "刷新知识库",
    confirmDeleteFolder: "删除整个文件夹？",
    yes: "是",
    no: "否",
    renameFolder: "重命名文件夹",
    deleteFolder: "删除文件夹",
    webSourcesLabel: "网页来源",
    moreSources: (n: number) => `还有 ${n} 个`,
    collapseSources: "收起",
    readingFile: (name: string) => `正在阅读 ${name}`,
    retrievedExcerpt: "检索摘录",
    openFullDocument: "打开完整文档",
    copyExcerpt: "复制",
    copiedExcerpt: "已复制",
    pageLabel: (n: number) => `第 ${n} 页`,
    disclaimer: "Ciel 可能会出错。请对照内部文档核实。",
    copyright: "Copyright © aansensei",
    searchFiles: "搜索文件…",
    emptyFolder: "空文件夹",
    download: "下载",
    dropToIngest: "拖放 PDF 或图片以加入知识库",
    uploadingFile: (name: string) => `正在上传 "${name}"…`,
    uploadFailed: (name: string) => `无法上传 "${name}"。请重试。`,
    profile: "个人资料",
    readingUrl: "正在阅读",
    readingUrlDone: "已阅读",
    newNamePlaceholder: "新名称…",
    reasonPlaceholder: "请输入原因…",
    folderNamePrompt: "文件夹名称…",
    jpPastePlaceholder: "在此粘贴日文文本…",
    hybridLabel: "混合",
    showPassword: "显示密码",
    hidePassword: "隐藏密码",
    openSidebar: "打开侧栏",
    closeSidebar: "关闭侧栏",
    closePanel: "关闭",
    sendMessage: "发送",
    attachFile: "将文件添加到知识库",
    scrollToBottom: "滚动到最新消息",
    emptyKbHint: "上传文件后即可提问。",
    retryHint: "请重试，或更换模型。",
    typewriterPhrases: ["询问内部文档", "查找合同条款", "对照政策原文"],
    emptyStateTitle: "向 Ciel 询问内部文档",
    webSearchOn: "关闭网页搜索",
    webSearchOff: "开启网页搜索",
    filesCount: (n: number) => `${n} 个文件`,
    loginWrongCredentials: "邮箱或密码不正确",
    requestRename: "申请重命名",
    requestDeleteFolder: "申请删除整个文件夹",
    requestDeleteFile: "申请删除",
    renameEntireFolder: "重命名整个文件夹",
    deleteEntireFolder: "删除整个文件夹",
    deleteFolderConfirm: "删除？",
    deleteFolderGroupConfirm: "全部删除？",
    moveToFolder: "移动到文件夹",
    moveToPlaceholder: "移动到…",
    deleteFile: "删除文件",
    deleteDocument: "删除文档",
    viewDocument: "查看",
    reupload: "重新上传",
    relinked: (name: string) => `已重新关联 "${name}"`,
    reuploadFailed: "重新上传失败",
    fileMissing: "文件缺失",
    noFile: "无文件",
    chunksLabel: (n: number) => `${n} 个片段`,
    cancelJob: "取消",
    jobStuck: "卡住了？请取消",
    jobQueued: "排队中",
    jobExtracting: "正在提取文本…",
    jobChunking: "正在分段…",
    jobEmbedding: "正在生成向量…",
    jobCompleted: "就绪",
    jobFailed: "失败",
    cannotPreview: "无法直接预览。请下载后打开。",
    downloadFile: (name: string) => `下载 ${name}`,
    searchChatsBtn: "搜索对话",
    clearJpInput: "清除日文文本",
    editPromptAria: "编辑问题",
    summaryHeading: "摘要笔记",
    summaryLoading: "正在总结文档…",
    summaryError: "暂时无法生成摘要。",
    newFolderBadge: "新",
    adminNoDept: "管理员无需分配部门即可拥有权限",
    deptHeadTitle: "部门负责人审批本部门的文档增删请求",
    duplicateSkipped: (name: string) => `"${name}" 已存在于该文件夹，已跳过。`,
    uploadFailedShort: (name: string) => `失败："${name}"`,
    uploadingShort: (name: string) => `正在上传 "${name}"…`,
    deptHeadShort: "主管",
    allFolders: "全部文件夹",
    translatorTitle: "日语翻译",
    translatorPair: "日译越",
    memoryHint: "Ciel 会在每次对话中记住这些内容。也可以粘贴较长的提示词。",
    kbBrowserCounts: (docs: number, folders: number) => `${docs} 个文档 · ${folders} 个文件夹`,
    pendingRequests: "待审批请求",
    noRequests: "暂无请求",
    deleteDocRequest: "删除文档：",
    deleteFolderRequest: "删除整个文件夹：",
    addDocRequest: "添加文档：",
    pendingStatus: "待审批",
    approvedStatus: "已批准",
    rejectedStatus: "已拒绝",
    rejectReasonLabel: "拒绝原因",
    rejectReasonShown: (reason: string) => `原因：${reason}`,
    confirmDeleteAll: (name: string) => `确定删除 "${name}" 中的全部文档？除非保留原始文件，否则无法撤销。`,
    confirmDeleteAllBtn: "是，全部删除",
    approveBtn: "批准",
    rejectBtn: "拒绝",
    sendRequestBtn: "发送请求",
    renameRequestTitle: (name: string) => `重命名请求 "${name}"`,
    renameRequestHint: "管理员或董事会将审核此请求。",
    requestSentRename: (name: string) => `已发送 "${name}" 的重命名请求，等待管理员处理`,
    requestSentDelete: (name: string) => `已发送 "${name}" 的删除请求，等待审批`,
    requestFailed: "无法发送请求",
    requestApproved: "请求已批准",
    requestApproveFailed: "无法批准请求",
    requestRejected: "请求已拒绝",
    requestRejectFailed: "无法拒绝请求",
    sensitivityUpdateFailed: "无法更改保密级别",
    memorySaveFailed: "无法保存记忆",
    feedbackSaveFailed: "无法保存反馈",
    deptHeadCheckbox: "部门负责人，审批本部门的文档增删请求",
    viaEnv: "来自 .env",
    foldersSelected: (n: number) => `已选 ${n} 个文件夹`,
    backToAllFolders: "全部文件夹",
    exportSources: "来源",
    exportYou: "你",
    attachImage: "询问一张图片",
    removeImage: "移除图片",
    imageAttached: "已附图片",
    imageAttachedReload: "已发送图片。缩略图仅在本次会话中保留。",
    dropImageToAsk: "将图片拖到提问框以询问 Ciel",
    imageModelCannotSee: "当前模型无法读取图片。请更换模型或移除图片后再发送。",
    imageInvalid: "无法读取所附图片。请发送 PNG、JPEG 或 WebP 文件。",
    imageTypeNotAllowed: "仅接受 PNG、JPEG 或 WebP 图片。",
    imageTooLarge: "每张图片最大 4 MB。",
    imageTooMany: "每个问题最多 4 张图片。",
    imageWebpNotSupported: "当前模型不接受 WebP。请发送 PNG 或 JPEG，或更换模型。",
    imageCapabilityUnknown: "无法确认该模型能否读取图片。图片仍保持附加。",
    imageSendFailed: "图片未能发送。请重试。",
    imageHint: "此图片用于提问，不会加入知识库。",
    forgotPassword: "忘记密码",
    resetTitle: "重置密码",
    resetSubtitle: "输入邮箱、管理员提供的验证码和新密码。",
    resetCodePlaceholder: "重置码",
    resetNewPasswordPlaceholder: "新密码",
    resetConfirmPlaceholder: "再次输入新密码",
    resetBtn: "重置密码",
    resetLoading: "正在重置...",
    resetSuccess: "密码已更新。请用新密码登录。",
    resetInvalid: "验证码不正确或已过期。",
    resetTooMany: "尝试次数过多。请等待 15 分钟后再试。",
    resetFailed: "无法重置密码。请重试。",
    backToLogin: "返回登录",
    changePasswordTitle: "修改密码",
    changePasswordSubtitle: "输入当前密码和新密码。",
    changePasswordForced: "此账户必须先修改密码才能使用 Ciel。",
    currentPassword: "当前密码",
    newPassword: "新密码",
    confirmPassword: "确认新密码",
    changePasswordBtn: "修改密码",
    changePasswordLoading: "正在修改...",
    changePasswordSuccess: "密码已修改。",
    changePasswordMismatch: "两次输入的新密码不一致。",
    changePasswordTooShort: "密码至少需要 8 个字符。",
    changePasswordWrong: "当前密码不正确。",
    changePasswordFailed: "无法修改密码。请重试。",
    passwordMinHint: "新密码至少需要 8 个字符。",
    sessionsBtn: "已登录设备",
    sessionsTitle: "已登录设备",
    sessionsLastActivity: "最近活动",
    sessionsCurrent: "当前设备",
    sessionsEnd: "结束",
    sessionsEndOthers: "结束其他会话",
    sessionsEndAll: "结束全部会话",
    sessionsEmpty: "没有可显示的会话。",
    sessionsLoading: "正在加载会话...",
    sessionsFailed: "无法加载会话列表。",
    generateResetCode: "生成重置码",
    resetCodeTitle: "密码重置码",
    resetCodeHint: "此码只显示一次。请交给用户。30 分钟后失效，且只能使用一次。",
    resetCodeExpires: "过期时间",
    copyResetCode: "复制验证码",
    resetCodeCopied: "已复制",
    resetCodeFailed: "无法生成重置码。请重试。",
    csvImportTitle: "从 CSV 导入用户",
    csvImportHint: "必填列：email、role、department。创建账户前先查看每行错误。",
    csvChooseFile: "选择 CSV 文件",
    csvPreview: "预览",
    csvConfirm: "创建账户",
    csvLine: "行",
    csvOk: "可用",
    csvNoFile: "尚未选择文件。",
    csvPreviewFailed: "无法预览该 CSV 文件。",
    csvConfirmFailed: "无法创建账户。请修正错误后重试。",
    csvCreated: "账户已创建。临时密码仅显示这一次。",
    csvTempPassword: "临时密码",
    csvDownloadPasswords: "下载临时密码",
    csvHeaderEmail: "邮箱",
    csvHeaderRole: "角色",
    csvHeaderDepartment: "部门",
    csvHeaderErrors: "错误",
    csvFileErrors: "文件错误",
    csvExportUsers: "导出用户列表",
    csvExportFailed: "无法导出用户列表。",
    imageOnlyQuestion: "请描述所附图片。",
    generationStopped: "已停止生成。",
    generationStoppedEmpty: "在输出内容前已停止。",
    chatFailed: "无法连接知识库。请重试。",
    rateLimited: "请求过于频繁。请一分钟后重试。",
    moveFailed: "无法移动文档。",
    changePasswordSame: "新密码不能与临时密码相同。",
    csvErrEmailRequired: "缺少邮箱",
    csvErrEmailInvalid: "邮箱无效",
    csvErrEmailExists: "邮箱已存在",
    csvErrEmailDuplicated: "邮箱在文件中重复",
    csvErrRole: "角色必须是 admin 或 user",
    csvErrDepartment: "部门不存在",
    csvErrHeadValue: "is_department_head 必须是 true 或 false",
    csvErrHeadNeedsDepartment: "部门负责人必须指定部门",
    csvErrExpires: "expires_at 必须是 YYYY-MM-DD 或 unix 时间戳",
    csvErrNoHeader: "文件没有标题行",
    csvErrMissingColumns: "缺少列",
    csvErrNoRows: "文件没有数据行",
    csvErrTooLarge: "CSV 文件过大",
    csvErrTooManyRows: "CSV 文件行数过多",
  },
  ja: {
    knowledgeBase: "ナレッジベース",
    kbDocs: (n: number) => `${n} 件`,
    memory: "メモリ",
    memoryItems: (n: number) => `${n} 件`,
    clearData: "全データをクリアしてリセット",
    today: "今日",
    thisWeek: "直近 7 日間",
    older: "それ以前",
    pinned: "ピン留め",
    webSearchSuggestion: "Cielは、この質問には社内資料だけでは確信が持てないと感じています。ウェブで調べると役立つかもしれません。ウェブ検索を行いますか？",
    webSearchSuggestionYes: "はい",
    webSearchSuggestionNo: "いいえ",
    webSearchSuggestionConfirmed: "ウェブを検索しています…",
    webSearchSuggestionDeclined: "ウェブ検索をスキップしました",
    deleteConfirmTitle: "このチャットを削除しますか？",
    deleteConfirmDesc: "この操作は元に戻せません。チャット履歴とメモが完全に削除されます。",
    deleteBtn: "削除",
    cancelBtn: "キャンセル",
    language: "言語",
    newChat: "新しいチャット",
    globalMemory: (n: number) => `経験 (${n})`,
    chatMemory: "このチャット",
    noFiles: "ファイルなし",
    uploadFiles: "ファイルをアップロード",
    syncFolder: "フォルダを同期",
    syncing: (done: number, total: number) => `同期中 ${done}/${total}...`,
    sensitivityLabel: "機密レベル",
    sensitivityPublic: "公開",
    sensitivityInternal: "社内限定",
    sensitivityConfidential: "機密",
    sensitivitySecret: "極秘",
    duplicateTitle: "重複ドキュメント",
    duplicateDesc: (n: number) => `このフォルダには内容が同一のファイルが ${n} 件既に存在します。スキップしますか、それでもアップロードしますか？`,
    duplicateUploadAnyway: "それでもアップロード",
    duplicateSkipAll: "スキップ",
    addToExisting: "既存フォルダに追加",
    createNewFolder: "新しいフォルダを作成",
    selectTargetFolder: "対象フォルダを選択",
    back: "← 戻る",
    noFoldersYet: "フォルダがありません。先に作成してください。",
    uploadTo: (name: string) => `"${name}" にアップロード`,
    selectFolderFirst: "先にフォルダを選択",
    nameThisFolder: "フォルダ名を入力",
    filesWillUpload: (n: number) => `${n} ファイルがアップロードされます`,
    multiSyncTitle: "複数のサブフォルダを検出しました",
    multiSyncDesc: (n: number) => `ナレッジベースに${n}個の独立したフォルダを作成します。サブフォルダごとに1つ：`,
    multiSyncFileCount: (n: number) => `${n} ファイル`,
    multiSyncConfirmBtn: "すべて作成",
    folderNamePlaceholder: "フォルダ名...",
    cancel: "キャンセル",
    upload: "アップロード",
    stepWebSearch: (q: string) => `ウェブ検索中: "${q}"`,
    stepEmbedding: (q: string) => `解析中: "${q}"`,
    stepSearching: (q: string) => `ドキュメント検索: "${q}"`,
    stepFiltering: "関連箇所を絞り込み中…",
    stepGenerating: "回答を生成中…",
    chatPlaceholder: "Ciel に何でも質問…",
    webPlaceholder: "Ciel に質問, ウェブで検索します…",
    chatConversation: "会話",
    chatNotes: "メモ",
    activeChatBadge: "開いています",
    noteCount: (n: number) => `${n} 件のメモ`,
    noChatsForNotes: "チャットがまだありません。会話を始めるとメモを追加できます。",
    noQuestionsYet: "質問はまだありません。",
    noNotesYet: "メモはまだありません。",
    addNotePlaceholder: "メモを追加...",
    addBtn: "追加",
    clearNotesTitle: "メモを全て削除",
    exportBtn: "エクスポート",
    exportTitle: "チャットをエクスポート",
    exportFormatTxt: "テキスト",
    exportFormatMd: "Markdown",
    exportFormatDocx: "Word",
    exportFormatJson: "JSON",
    exportedToast: (name: string) => `"${name}" をエクスポートしました`,
    tableColItem: "項目",
    tableColContent: "内容",
    sourceMatch: "出典と一致",
    sourceMatchBar: "回答との一致度",
    sourceMatchHint: "回答の数値・名称・内容のうち、引用文書に実際に含まれる割合",
    noAnswerReturned: "モデルから応答がありませんでした, 再試行するか、別のモデルに切り替えてください。",
    feedbackGoodTitle: "役に立った回答",
    feedbackBadTitle: "不十分な回答",
    effortFast: "高速",
    effortBalanced: "バランス",
    effortReasoning: "推論重視",
    effortFastTitle: "最速の応答, 深い分析ステップを省略します",
    effortBalancedTitle: "速度と精度のバランス（デフォルト）",
    effortReasoningTitle: "より深く分析し、複数の情報源を照合します, 低速",
    promptTemplatesBtn: "プロンプトテンプレート",
    promptTemplatesHeader: "テンプレート",
    deleteTemplateTitle: "テンプレートを削除",
    pinTemplateTitle: "テンプレートをピン留め",
    unpinTemplateTitle: "ピン留め解除",
    templateSearchPlaceholder: "テンプレートを検索...",
    templateNoResults: "該当するテンプレートがありません",
    templateNamePlaceholder: "テンプレート名...",
    templatePromptPlaceholder: "プロンプト内容...",
    templatePlaceholderHint: "ヒント: プロンプト内で [記入する箇所] のように書くと、テンプレート挿入時にその部分が自動選択され、そのまま上書き入力できます。",
    saveBtn: "保存",
    addTemplateBtn: "新しいテンプレートを追加",
    regenerateTitle: "現在選択中のモデルで再回答",
    regenerateBtn: "再試行",
    regenerateWithModelTitle: "別のモデルで再試行",
    regenerateModelMenuHeader: "再試行に使うモデルを選択",
    stopBtn: "停止",
    memoryExamplePlaceholder: "例：私はPhongです、AIエンジニアをしています...",
    copyBtn: "コピー",
    copiedBtn: "コピー済み",
    editPromptTitle: "プロンプトを編集",
    editSendBtn: "送信",
    editCancelBtn: "キャンセル",
    useAndSendTitle: "使用してすぐに送信",
    editTemplateTitle: "テンプレートを編集",
    txCharCount: (n: number) => `${n} 文字`,
    txCtrlEnterHint: "Ctrl+Enterで翻訳",
    txTranslateBtn: "今すぐ翻訳 →",
    txTranslating: "翻訳中…",
    txProgressLabel: (p: number) => `翻訳中… ${p}%`,
    txDoneLabel: "✓ 完了",
    txErrorLabel: "エラー",
    txResetBtn: "リセット",
    txResidualWarning: (n: number) => `翻訳に未翻訳の漢字・日本語文字が${n}文字残っています, モデルが難しいテキストを処理しきれなかった可能性があります。より高性能なモデル（Claude、Gemini 2.5）で再試行してください。`,
    txEmptyPlaceholder: "翻訳結果はここに表示されます",
    txNoApiKey: (provider: string) => `${provider} の API キーが未設定です。⚙ モデル → キーを入力するか、.env に ${provider.toUpperCase()}_API_KEY を設定してください`,
    txJapaneseLabel: "日本語",
    txVietnameseLabel: "ベトナム語",
    txViaProvider: (provider: string, isEnv: boolean) => `${provider} 経由${isEnv ? "（env）" : ""}`,
    selectApiProvider: "APIプロバイダーを選択",
    enterApiKeyFor: (label: string) => `${label} の API キーを入力：`,
    pleaseEnterApiKey: "APIキーを入力してください",
    saveAndContinue: "保存して続ける",
    getKeyAt: "キーの取得：",
    loadingDots: "読み込み中...",
    connectedLabel: "接続済み",
    changeApiKey: "APIキーを変更",
    notInstalledLabel: "⚠ 未インストール",
    chatModeLabel: "チャット",
    translateModeLabel: "JP翻訳",
    loginTitle: "chatRAG にログイン",
    loginSubtitle: "付与されたアカウントでログインしてください",
    loginEmailPlaceholder: "メールアドレス",
    loginPasswordPlaceholder: "パスワード",
    loginBtn: "ログイン",
    loginLoading: "ログイン中...",
    loginGenericError: "ログインに失敗しました。接続を確認してください。",
    logoutBtn: "ログアウト",
    clearDataConfirmTitle: "すべてのデータを削除しますか？",
    clearDataConfirmDesc: "このブラウザに保存されているチャット、設定、APIキーがすべて完全に削除されます。確認のためパスワードを入力してください。",
    clearDataPasswordPlaceholder: "確認のためパスワードを入力",
    clearDataWrongPassword: "パスワードが正しくありません",
    clearDataConfirmBtn: "完全に削除",
    kbDeleteConfirmTitle: "ナレッジベースから削除しますか？",
    kbDeleteConfirmDesc: "この操作は元に戻せず、会社全体に影響します。確認のため管理者パスワードを入力してください。",
    kbDeleteConfirmBtn: "完全に削除",
    userMgmtBtn: "ユーザー管理",
    userMgmtTitle: "ユーザー管理",
    auditBtn: "監査とご利用状況",
    auditTitle: "利用監査ログ",
    auditTotalQueries: "合計質問数",
    auditAvgLatency: "平均レイテンシ",
    auditErrors: "エラー数",
    auditByModel: "モデル別",
    auditByUser: "ユーザー別",
    auditLogHeading: "詳細ログ",
    auditNoData: "データがありません",
    auditFilterPlaceholder: "メールで絞り込み...",
    auditDocsCount: (n: number) => `${n} 件の文書`,
    userMgmtGenericError: "エラーが発生しました。もう一度お試しください。",
    userMgmtRoleUser: "ユーザー",
    userMgmtRoleAdmin: "管理者",
    userMgmtAddBtn: "ユーザーを追加",
    userMgmtYouLabel: "あなた",
    userMgmtDeleteConfirmTitle: "このアカウントを削除しますか？",
    userMgmtDeleteConfirmDesc: "このユーザーはログインできなくなります。",
    userMgmtNoDepartment: "部署未設定",
    userMgmtExpiryLabel: "有効期限",
    userMgmtExpiryNone: "無期限",
    userMgmtExpiryExpired: "期限切れ",
    userMgmtExpiryClearTitle: "有効期限を削除（無期限にする）",

    searchChats: "チャットを検索…",
    selectChats: "チャットを複数選択",
    noChatsYet: "チャットはまだありません",
    pinChat: "ピン留め",
    unpinChat: "ピン留め解除",
    deleteChat: "削除",
    selectedCount: (n: number) => `${n} 件選択中`,
    clearSelection: "選択を解除",
    deleteSelected: "選択項目を削除",
    renameRequests: "名前変更リクエスト",
    newFolder: "新しいフォルダ",
    refreshKb: "ナレッジベースを更新",
    confirmDeleteFolder: "フォルダ全体を削除しますか？",
    yes: "はい",
    no: "いいえ",
    renameFolder: "フォルダ名を変更",
    deleteFolder: "フォルダを削除",
    webSourcesLabel: "ウェブ出典",
    moreSources: (n: number) => `他 ${n} 件`,
    collapseSources: "折りたたむ",
    readingFile: (name: string) => `${name} を読んでいます`,
    retrievedExcerpt: "抽出箇所",
    openFullDocument: "文書全体を開く",
    copyExcerpt: "コピー",
    copiedExcerpt: "コピー済み",
    pageLabel: (n: number) => `${n} ページ`,
    disclaimer: "Ciel は誤ることがあります。社内資料と照合してください。",
    copyright: "Copyright © aansensei",
    searchFiles: "ファイルを検索…",
    emptyFolder: "空のフォルダ",
    download: "ダウンロード",
    dropToIngest: "PDF または画像をドロップしてナレッジベースに追加",
    uploadingFile: (name: string) => `"${name}" をアップロード中…`,
    uploadFailed: (name: string) => `"${name}" をアップロードできませんでした。再試行してください。`,
    profile: "プロフィール",
    readingUrl: "読み込み中",
    readingUrlDone: "読み込み済み",
    newNamePlaceholder: "新しい名前…",
    reasonPlaceholder: "理由を入力…",
    folderNamePrompt: "フォルダ名…",
    jpPastePlaceholder: "日本語のテキストをここに貼り付けてください…",
    hybridLabel: "ハイブリッド",
    showPassword: "パスワードを表示",
    hidePassword: "パスワードを隠す",
    openSidebar: "サイドバーを開く",
    closeSidebar: "サイドバーを閉じる",
    closePanel: "閉じる",
    sendMessage: "送信",
    attachFile: "ナレッジベースにファイルを追加",
    scrollToBottom: "最新のメッセージへ移動",
    emptyKbHint: "ファイルをアップロードして質問を始められます。",
    retryHint: "再試行するか、別のモデルを選んでください。",
    typewriterPhrases: ["社内資料について質問する", "契約の条項を探す", "方針を出典と照合する"],
    emptyStateTitle: "社内資料について Ciel に質問",
    webSearchOn: "ウェブ検索をオフ",
    webSearchOff: "ウェブ検索をオン",
    filesCount: (n: number) => `${n} 件のファイル`,
    loginWrongCredentials: "メールアドレスまたはパスワードが正しくありません",
    requestRename: "名前変更を依頼",
    requestDeleteFolder: "フォルダ削除を依頼",
    requestDeleteFile: "削除を依頼",
    renameEntireFolder: "フォルダ全体の名前を変更",
    deleteEntireFolder: "フォルダ全体を削除",
    deleteFolderConfirm: "削除しますか？",
    deleteFolderGroupConfirm: "すべて削除しますか？",
    moveToFolder: "フォルダへ移動",
    moveToPlaceholder: "移動先…",
    deleteFile: "ファイルを削除",
    deleteDocument: "ドキュメントを削除",
    viewDocument: "表示",
    reupload: "再アップロード",
    relinked: (name: string) => `"${name}" を再リンクしました`,
    reuploadFailed: "再アップロードに失敗しました",
    fileMissing: "ファイルがありません",
    noFile: "ファイルなし",
    chunksLabel: (n: number) => `${n} チャンク`,
    cancelJob: "キャンセル",
    jobStuck: "停止していますか？キャンセルしてください",
    jobQueued: "待機中",
    jobExtracting: "テキストを抽出中…",
    jobChunking: "分割中…",
    jobEmbedding: "埋め込み中…",
    jobCompleted: "準備完了",
    jobFailed: "失敗",
    cannotPreview: "このファイルは直接表示できません。ダウンロードして開いてください。",
    downloadFile: (name: string) => `${name} をダウンロード`,
    searchChatsBtn: "チャットを検索",
    clearJpInput: "日本語テキストを消去",
    editPromptAria: "質問を編集",
    summaryHeading: "要約ノート",
    summaryLoading: "ドキュメントを要約中…",
    summaryError: "現在要約を生成できません。",
    newFolderBadge: "新規",
    adminNoDept: "管理者は部門の割り当てなしで権限があります",
    deptHeadTitle: "この部門の資料追加と削除の依頼を承認する部門長",
    duplicateSkipped: (name: string) => `"${name}" はこのフォルダに既にあります。スキップしました。`,
    uploadFailedShort: (name: string) => `失敗: "${name}"`,
    uploadingShort: (name: string) => `"${name}" をアップロード中…`,
    deptHeadShort: "長",
    allFolders: "すべてのフォルダ",
    translatorTitle: "日本語翻訳",
    translatorPair: "日本語からベトナム語",
    memoryHint: "Ciel は毎回の会話でこれらを覚えます。長いプロンプトも貼り付けできます。",
    kbBrowserCounts: (docs: number, folders: number) => `${docs} 件の資料 · ${folders} フォルダ`,
    pendingRequests: "承認待ちの依頼",
    noRequests: "依頼はありません",
    deleteDocRequest: "資料を削除:",
    deleteFolderRequest: "フォルダ全体を削除:",
    addDocRequest: "資料を追加:",
    pendingStatus: "承認待ち",
    approvedStatus: "承認済み",
    rejectedStatus: "却下",
    rejectReasonLabel: "却下の理由",
    rejectReasonShown: (reason: string) => `理由: ${reason}`,
    confirmDeleteAll: (name: string) => `"${name}" 内の資料をすべて削除しますか？元のファイルが残っていない限り元に戻せません。`,
    confirmDeleteAllBtn: "はい、すべて削除",
    approveBtn: "承認",
    rejectBtn: "却下",
    sendRequestBtn: "依頼を送る",
    renameRequestTitle: (name: string) => `"${name}" の名前変更依頼`,
    renameRequestHint: "管理者または役員がこの依頼を確認します。",
    requestSentRename: (name: string) => `"${name}" の名前変更依頼を送りました。管理者の確認待ちです。`,
    requestSentDelete: (name: string) => `"${name}" の削除依頼を送りました。承認待ちです。`,
    requestFailed: "依頼を送れませんでした",
    requestApproved: "依頼を承認しました",
    requestApproveFailed: "依頼を承認できませんでした",
    requestRejected: "依頼を却下しました",
    requestRejectFailed: "依頼を却下できませんでした",
    sensitivityUpdateFailed: "機密レベルを変更できませんでした",
    memorySaveFailed: "メモリを保存できませんでした",
    feedbackSaveFailed: "フィードバックを保存できませんでした",
    deptHeadCheckbox: "部門長。この部門の資料追加と削除の依頼を承認します",
    viaEnv: ".env から",
    foldersSelected: (n: number) => `${n} フォルダを選択中`,
    backToAllFolders: "すべてのフォルダ",
    exportSources: "出典",
    exportYou: "あなた",
    attachImage: "画像について質問する",
    removeImage: "画像を外す",
    imageAttached: "添付画像",
    imageAttachedReload: "画像を送信しました。サムネイルはこのセッション中だけ表示されます。",
    dropImageToAsk: "質問欄に画像をドロップして Ciel に質問します",
    imageModelCannotSee: "選択中のモデルは画像を読めません。別のモデルを選ぶか、画像を外してから送信してください。",
    imageInvalid: "添付画像を読み取れませんでした。PNG、JPEG、WebP を送ってください。",
    imageTypeNotAllowed: "PNG、JPEG、WebP の画像だけを受け付けます。",
    imageTooLarge: "画像は1枚あたり最大 4 MB です。",
    imageTooMany: "1つの質問に付けられる画像は最大 4 枚です。",
    imageWebpNotSupported: "選択中のモデルは WebP を受け付けません。PNG か JPEG を送るか、別のモデルを選んでください。",
    imageCapabilityUnknown: "このモデルが画像を読めるか確認できませんでした。画像は添付したままです。",
    imageSendFailed: "画像を送信できませんでした。もう一度お試しください。",
    imageHint: "この画像は質問用です。ナレッジベースには追加されません。",
    forgotPassword: "パスワードを忘れた",
    resetTitle: "パスワードを再設定",
    resetSubtitle: "メール、管理者が渡したコード、新しいパスワードを入力してください。",
    resetCodePlaceholder: "再設定コード",
    resetNewPasswordPlaceholder: "新しいパスワード",
    resetConfirmPlaceholder: "新しいパスワードを再入力",
    resetBtn: "パスワードを再設定",
    resetLoading: "再設定しています...",
    resetSuccess: "パスワードを更新しました。新しいパスワードでログインしてください。",
    resetInvalid: "コードが違うか、期限切れです。",
    resetTooMany: "試行回数が多すぎます。15 分待ってから再度お試しください。",
    resetFailed: "パスワードを再設定できませんでした。もう一度お試しください。",
    backToLogin: "ログインに戻る",
    changePasswordTitle: "パスワードを変更",
    changePasswordSubtitle: "現在のパスワードと新しいパスワードを入力してください。",
    changePasswordForced: "このアカウントは、Ciel を使う前にパスワードを変更する必要があります。",
    currentPassword: "現在のパスワード",
    newPassword: "新しいパスワード",
    confirmPassword: "新しいパスワードを確認",
    changePasswordBtn: "パスワードを変更",
    changePasswordLoading: "変更しています...",
    changePasswordSuccess: "パスワードを変更しました。",
    changePasswordMismatch: "新しいパスワードが一致しません。",
    changePasswordTooShort: "パスワードは 8 文字以上必要です。",
    changePasswordWrong: "現在のパスワードが正しくありません。",
    changePasswordFailed: "パスワードを変更できませんでした。もう一度お試しください。",
    passwordMinHint: "新しいパスワードは 8 文字以上必要です。",
    sessionsBtn: "ログイン中の端末",
    sessionsTitle: "ログイン中の端末",
    sessionsLastActivity: "最終操作",
    sessionsCurrent: "この端末",
    sessionsEnd: "終了",
    sessionsEndOthers: "他のセッションを終了",
    sessionsEndAll: "すべてのセッションを終了",
    sessionsEmpty: "表示できるセッションがありません。",
    sessionsLoading: "セッションを読み込んでいます...",
    sessionsFailed: "セッション一覧を読み込めませんでした。",
    generateResetCode: "再設定コードを作成",
    resetCodeTitle: "パスワード再設定コード",
    resetCodeHint: "このコードは一度だけ表示されます。ユーザーに渡してください。30 分で期限切れになり、1 回だけ使えます。",
    resetCodeExpires: "有効期限",
    copyResetCode: "コードをコピー",
    resetCodeCopied: "コピーしました",
    resetCodeFailed: "再設定コードを作成できませんでした。もう一度お試しください。",
    csvImportTitle: "CSV からユーザーを取り込む",
    csvImportHint: "必須列は email、role、department です。アカウントを作る前に各行のエラーを確認します。",
    csvChooseFile: "CSV ファイルを選ぶ",
    csvPreview: "プレビュー",
    csvConfirm: "アカウントを作成",
    csvLine: "行",
    csvOk: "問題なし",
    csvNoFile: "ファイルが選ばれていません。",
    csvPreviewFailed: "CSV ファイルをプレビューできませんでした。",
    csvConfirmFailed: "アカウントを作成できませんでした。エラーを直してから再度お試しください。",
    csvCreated: "アカウントを作成しました。一時パスワードはこの一度だけ表示されます。",
    csvTempPassword: "一時パスワード",
    csvDownloadPasswords: "一時パスワードをダウンロード",
    csvHeaderEmail: "メール",
    csvHeaderRole: "役割",
    csvHeaderDepartment: "部署",
    csvHeaderErrors: "エラー",
    csvFileErrors: "ファイルのエラー",
    csvExportUsers: "ユーザー一覧を書き出す",
    csvExportFailed: "ユーザー一覧を書き出せませんでした。",
    imageOnlyQuestion: "添付した画像を説明してください。",
    generationStopped: "生成を停止しました。",
    generationStoppedEmpty: "出力の前に停止しました。",
    chatFailed: "ナレッジベースに接続できませんでした。もう一度お試しください。",
    rateLimited: "リクエストが多すぎます。1分ほど待ってからもう一度お試しください。",
    moveFailed: "ドキュメントを移動できませんでした。",
    changePasswordSame: "新しいパスワードは一時パスワードと別にしてください。",
    csvErrEmailRequired: "メールがありません",
    csvErrEmailInvalid: "メールの形式が正しくありません",
    csvErrEmailExists: "このメールは登録済みです",
    csvErrEmailDuplicated: "ファイル内でメールが重複しています",
    csvErrRole: "役割は admin か user にしてください",
    csvErrDepartment: "部署が存在しません",
    csvErrHeadValue: "is_department_head は true か false にしてください",
    csvErrHeadNeedsDepartment: "部門長には部署が必要です",
    csvErrExpires: "expires_at は YYYY-MM-DD か unix タイムスタンプにしてください",
    csvErrNoHeader: "ファイルに見出し行がありません",
    csvErrMissingColumns: "列が足りません",
    csvErrNoRows: "ファイルにデータ行がありません",
    csvErrTooLarge: "CSV ファイルが大きすぎます",
    csvErrTooManyRows: "CSV ファイルの行が多すぎます",
  },
} as const;

type UploadJob = {
  jobId: string;
  filename: string;
  status: "queued" | "extracting" | "chunking" | "embedding" | "completed" | "failed";
  step?: string;
  error?: string;
  progress?: number;
  progressAt?: number;
};

type KBDocument = {
  document_id: string;
  source: string;
  pages: number | null;
  chunk_count: number;
  collection?: string;
  has_file?: boolean;
  file_path?: string;
  sensitivity?: "public" | "internal" | "confidential" | "secret";
  // Which page to jump to on open, distinct from `pages` (the document's
  // total page count). Set when opening from a chat citation whose retrieved
  // chunk started at a known PDF page.
  openAtPage?: number;
};

// ── Types ──────────────────────────────────────────────────────────────────

type Source = {
  id: string;
  // The [N] used for this document in the answer. Chats saved without it use the list position.
  number?: number;
  title: string;
  type: "pdf" | "database" | "doc";
  excerpt: string;
  page?: number;
  date: string;
  confidence: number;
  documentId?: string;
  filename?: string;
  sensitivity?: "public" | "internal" | "confidential" | "secret";
};

type WebSource = { title: string; href: string; domain: string; snippet?: string };

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  webSources?: WebSource[];
  isStreaming?: boolean;
  followUps?: string[];
  confidence?: number | null;
  suggestWebSearch?: boolean;
  feedback?: "up" | "down";
  model?: string;
  images?: ChatImageMarker[];
};

type Chat = {
  id: string;
  title: string;
  createdAt: number;
  messages: Message[];
  pinned?: boolean;
  notes?: string[];
};

const STORAGE_KEY = "chatrag_sessions";

// Scoped per user so switching accounts on the same browser never shows the
// previous account's cached chats before the server round-trip completes.
function chatsStorageKey(userId: string | null | undefined): string {
  return userId ? `${STORAGE_KEY}_${userId}` : STORAGE_KEY;
}

function loadChatsFromStorage(userId: string | null | undefined): Chat[] {
  try {
    const raw = localStorage.getItem(chatsStorageKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? stripChatImagesForStorage(parsed) : [];
  } catch {
    return [];
  }
}

function saveChatsToStorage(chats: Chat[], userId: string | null | undefined) {
  localStorage.setItem(chatsStorageKey(userId), JSON.stringify(stripChatImagesForStorage(chats)));
}

type PromptTemplate = { id: string; name: string; prompt: string; pinned?: boolean };

const DEFAULT_PROMPT_TEMPLATES: Record<Lang, PromptTemplate[]> = {
  vi: [
    { id: "d1", name: "Tóm tắt báo cáo", prompt: "Tóm tắt [tài liệu] thành các gạch đầu dòng ngắn gọn, nêu rõ số liệu quan trọng." },
    { id: "d2", name: "Dịch sang tiếng Anh", prompt: "Dịch [đoạn văn sau] sang tiếng Anh, giữ nguyên văn phong." },
    { id: "d3", name: "Hỏi đáp chính sách", prompt: "Câu hỏi thường gặp về [chủ đề]." },
    { id: "d4", name: "So sánh chi tiết", prompt: "So sánh chi tiết [các phương án/tài liệu], trình bày dạng bảng." },
    { id: "d5", name: "Giải thích đơn giản", prompt: "Giải thích [nội dung] như đang nói với người mới bắt đầu, tránh thuật ngữ chuyên môn." },
  ],
  en: [
    { id: "d1", name: "Summarize report", prompt: "Summarize [the document] into concise bullet points, highlighting key figures." },
    { id: "d2", name: "Translate to English", prompt: "Translate [the passage] into English, keeping the original tone." },
    { id: "d3", name: "Policy FAQ", prompt: "Frequently asked questions about [the topic]." },
    { id: "d4", name: "Detailed comparison", prompt: "Compare [the options/documents] in detail, presented as a table." },
    { id: "d5", name: "Explain simply", prompt: "Explain [the content] as if talking to a beginner, avoiding jargon." },
  ],
  zh: [
    { id: "d1", name: "总结报告", prompt: "将[文档]总结为简明的要点，突出重要数据。" },
    { id: "d2", name: "翻译成英文", prompt: "将[段落]翻译成英文，保持原有风格。" },
    { id: "d3", name: "政策问答", prompt: "关于[主题]的常见问题。" },
    { id: "d4", name: "详细对比", prompt: "详细比较[方案/文档]，以表格形式呈现。" },
    { id: "d5", name: "简单解释", prompt: "像对初学者解释一样说明[内容]，避免专业术语。" },
  ],
  ja: [
    { id: "d1", name: "レポート要約", prompt: "[文書]を簡潔な箇条書きにまとめ、重要な数値を明記してください。" },
    { id: "d2", name: "英語に翻訳", prompt: "[文章]を元の文体を保ったまま英語に翻訳してください。" },
    { id: "d3", name: "よくある質問", prompt: "[トピック]についてのよくある質問。" },
    { id: "d4", name: "詳細比較", prompt: "[選択肢・資料]を表形式で詳しく比較してください。" },
    { id: "d5", name: "簡単に説明", prompt: "専門用語を避け、初心者に説明するように[内容]を説明してください。" },
  ],
};

const PROMPT_TEMPLATES_KEY = "chatrag_prompt_templates";

function loadPromptTemplates(): PromptTemplate[] {
  try {
    const raw = localStorage.getItem(PROMPT_TEMPLATES_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // fall through to defaults
  }
  const lang = (localStorage.getItem("ui_lang") as Lang) || "vi";
  return DEFAULT_PROMPT_TEMPLATES[lang] || DEFAULT_PROMPT_TEMPLATES.vi;
}

function savePromptTemplates(templates: PromptTemplate[]) {
  localStorage.setItem(PROMPT_TEMPLATES_KEY, JSON.stringify(templates));
}

function chatGroup(createdAt: number): "today" | "week" | "older" {
  const diff = Date.now() - createdAt;
  if (diff < 86_400_000) return "today";
  if (diff < 7 * 86_400_000) return "week";
  return "older";
}

type Collection = { name: string; doc_count: number };

type KbRequest = {
  id: string;
  requester_id: string;
  requester_email: string;
  collection: string;
  new_name: string;
  status: "pending" | "approved" | "rejected";
  reason: string | null;
  created_at: number;
  resolved_at: number | null;
  resolved_by: string | null;
  request_type: "rename" | "delete" | "add";
  document_id: string | null;
  filename: string | null;
};
type ChatScope = { type: "all" } | { type: "selected"; collections: string[] };
type Suggestion = { title: string; subtitle: string };

const SUGGESTION_ICONS = [BarChart3, BookOpen, Shield, Database];


async function translateStreamDirect(
  text: string,
  apiKey: string,
  _provider: string,
  onChunk: (t: string) => void,
  onDone: () => void,
  onError: (msg: string) => void,
  model?: string
) {
  try {
    const resp = await fetch("/chat/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, api_key: apiKey || null, model: model || null }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err?.detail || `HTTP ${resp.status}`);
    }
    const reader = resp.body!.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        try {
          const json = JSON.parse(raw);
          if (json.type === "token" && json.token) onChunk(json.token);
        } catch {}
      }
    }
    onDone();
  } catch (err: unknown) {
    onError(err instanceof Error ? err.message : "Lỗi không xác định");
  }
}

const CJK_RESIDUAL_RE = /[぀-ヿ㐀-䶿一-鿿豈-﫿]/g;

export function countResidualCJK(text: string): number {
  return (text.match(CJK_RESIDUAL_RE) || []).length;
}

// A picked folder can contain files directly at its root AND/OR nested in subfolders
// (e.g. AanJSC_Documents/Executive/foo.pdf). Group by the immediate subfolder so each
// subfolder becomes its own collection instead of everything being flattened into one
// collection named after the top-level folder.
export function groupFilesByFolderPath<T extends { webkitRelativePath?: string }>(
  files: T[]
): { collection: string; files: T[] }[] {
  const groups = new Map<string, T[]>();
  let rootName = "New Folder";
  for (const f of files) {
    const rawPath = f.webkitRelativePath || "";
    const segments = rawPath.split("/").filter(Boolean);
    rootName = segments[0] || rootName;
    const key = segments.length >= 3 ? `${rootName}/${segments[1]}` : rootName;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(f);
  }
  return Array.from(groups, ([collection, groupFiles]) => ({ collection, files: groupFiles }));
}

function crc32(bytes: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function zipStore(files: { name: string; data: Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const u16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
  const parts: (Uint8Array | number[])[] = [];
  const central: (Uint8Array | number[])[] = [];
  let offset = 0;
  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const crc = crc32(f.data);
    const size = f.data.length;
    const header = [
      0x50, 0x4b, 0x03, 0x04, ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
      ...u32(crc), ...u32(size), ...u32(size), ...u16(nameBytes.length), ...u16(0),
    ];
    parts.push(header, nameBytes, f.data);
    central.push([
      0x50, 0x4b, 0x01, 0x02, ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
      ...u32(crc), ...u32(size), ...u32(size), ...u16(nameBytes.length),
      ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset),
    ], nameBytes);
    offset += header.length + nameBytes.length + size;
  }
  const centralSize = central.reduce((a, c) => a + c.length, 0);
  const end = [
    0x50, 0x4b, 0x05, 0x06, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length),
    ...u32(centralSize), ...u32(offset), ...u16(0),
  ];
  const toBytes = (x: Uint8Array | number[]) => (x instanceof Uint8Array ? x : new Uint8Array(x));
  const blobParts = [...parts, ...central, end].map(toBytes);
  return new Blob(blobParts as BlobPart[], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

function formatSourceLines(m: Message): string[] {
  const lines: string[] = [];
  if (m.sources && m.sources.length) {
    lines.push(...m.sources.map((s) => s.filename || s.title));
  }
  if (m.webSources && m.webSources.length) {
    lines.push(...m.webSources.map((s) => `${s.title} (${s.href})`));
  }
  return lines;
}

function buildDocx(title: string, messages: { role: string; content: string; sourceLines?: string[] }[], labels: { you: string; sources: string }): Blob {
  const enc = new TextEncoder();
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const para = (text: string, bold = false) => {
    const runs = esc(text).split("\n").map((ln, i) => (i > 0 ? "<w:br/>" : "") + `<w:t xml:space="preserve">${ln}</w:t>`).join("");
    return `<w:p><w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}${runs}</w:r></w:p>`;
  };
  const body = [para(title, true)];
  for (const m of messages) {
    body.push(para(m.role === "user" ? `${labels.you}:` : "Ciel:", true));
    body.push(para(m.content.trim()));
    if (m.sourceLines && m.sourceLines.length) {
      body.push(para(`${labels.sources}: ` + m.sourceLines.join(", ")));
    }
  }
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}<w:sectPr/></w:body></w:document>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return zipStore([
    { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
    { name: "_rels/.rels", data: enc.encode(rels) },
    { name: "word/document.xml", data: enc.encode(documentXml) },
  ]);
}

const BULLET_KV_RE = /^[-*]\s+([^:：]+)[:：]\s*(.+)$/;

function tryConvertListToTable(text: string, colItem: string, colContent: string): string {
  if (text.includes("|")) return text;
  const lines = text.split("\n");
  const items: { label: string; value: string }[] = [];
  let start = -1;
  let end = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(BULLET_KV_RE);
    if (m) {
      if (start === -1) start = i;
      end = i;
      items.push({ label: m[1].trim(), value: m[2].trim() });
    } else if (start !== -1) {
      break;
    }
  }
  if (items.length < 3) return text;
  const table = [
    `| ${colItem} | ${colContent} |`,
    "|---|---|",
    ...items.map((it) => `| ${it.label} | ${it.value} |`),
  ];
  return [...lines.slice(0, start), ...table, ...lines.slice(end + 1)].join("\n");
}

// ── Sub-components ─────────────────────────────────────────────────────────

function SourceIcon({ type }: { type: Source["type"] }) {
  if (type === "pdf") return <FileText size={11} className="shrink-0" />;
  if (type === "database") return <Database size={11} className="shrink-0" />;
  return <BookOpen size={11} className="shrink-0" />;
}

function sourceNumber(sources: Source[], source: Source): number {
  return source.number ?? sources.indexOf(source) + 1;
}

function matchColor(value: number): string {
  return value >= 75 ? "#10b981" : value >= 55 ? "#f59e0b" : "#ef4444";
}

function ConfidenceDot({ value }: { value: number }) {
  return (
    <span
      className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
      style={{ backgroundColor: matchColor(value) }}
      title={`${value}%`}
    />
  );
}

function SourceChip({
  source,
  onClick,
  active,
  id,
  number,
}: {
  source: Source;
  onClick: () => void;
  active: boolean;
  id?: string;
  number?: number;
}) {
  return (
    <button
      id={id}
      onClick={onClick}
      className="ui-chip group flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium"
      style={{
        background: active
          ? "rgba(59,130,246,0.15)"
          : "var(--card)",
        border: active
          ? "1px solid rgba(59,130,246,0.4)"
          : "1px solid var(--border)",
        color: active ? "var(--foreground)" : "var(--muted-foreground)",
        borderRadius: "var(--radius-control)",
      }}
    >
      {number !== undefined && (
        <span
          className="inline-flex items-center justify-center shrink-0 rounded text-[10px] font-semibold"
          style={{ minWidth: 14, height: 14, background: "rgba(59,130,246,0.18)", border: "1px solid rgba(59,130,246,0.35)", color: "#93c5fd" }}
        >
          {number}
        </span>
      )}
      <ConfidenceDot value={source.confidence} />
      <SourceIcon type={source.type} />
      <span className="max-w-[140px] truncate">{source.title}</span>
      <ChevronRight
        size={10}
        className="shrink-0 opacity-40 transition-transform duration-200 group-hover:translate-x-0.5"
      />
    </button>
  );
}

declare global {
  interface Window {
    katex?: { renderToString: (tex: string, opts: object) => string };
  }
}

function renderLatex(tex: string, display: boolean): string {
  try {
    if (window.katex) {
      return window.katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "html" });
    }
  } catch { /* noop */ }
  return display ? `$$${tex}$$` : `$${tex}$`;
}

// Between single dollar signs is math only if no space touches them inside and no digit follows
// the closing one, so "$45 at home and $70 abroad" stays two amounts of money.
export const INLINE_SPLIT_RE = /(\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]*?[^$\s]\$(?!\d)|\[\d+\]|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g;

function InlineContent({ text, sources, onSourceClick }: {
  text: string;
  sources?: Source[];
  onSourceClick: (s: Source) => void;
}) {
  const parts = text.split(INLINE_SPLIT_RE);

  return (
    <>
      {parts.map((part, i) => {
        if (!part) return null;
        if (part.startsWith("$$") && part.endsWith("$$"))
          return <span key={i} dangerouslySetInnerHTML={{ __html: renderLatex(part.slice(2, -2), true) }} />;
        if (part.startsWith("$") && part.endsWith("$") && part.length > 2)
          return <span key={i} dangerouslySetInnerHTML={{ __html: renderLatex(part.slice(1, -1), false) }} />;
        const cm = part.match(/^\[(\d+)\]$/);
        if (cm) {
          const n = parseInt(cm[1], 10);
          const src = sources?.find((x) => sourceNumber(sources, x) === n);
          if (src) {
            return (
              <button key={i} type="button" onClick={() => onSourceClick(src)} title={src.title}
                data-citation={n}
                aria-label={src.title}
                className="ui-chip inline-flex items-center justify-center mx-0.5 px-1.5 text-[10px] font-semibold"
                style={{ background: "rgba(59,130,246,0.18)", border: "1px solid rgba(59,130,246,0.35)", color: "var(--foreground)", verticalAlign: "middle", lineHeight: "1.4", borderRadius: "var(--radius-control)" }}>
                {part}
              </button>
            );
          }
          return <span key={i}>{part}</span>;
        }
        if (part.startsWith("**") && part.endsWith("**"))
          return <strong key={i} style={{ color: "#F5F5F7", fontWeight: 600 }}>{part.slice(2, -2)}</strong>;
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2)
          return <em key={i} style={{ fontStyle: "italic", color: "#d1d1d6" }}>{part.slice(1, -1)}</em>;
        if (part.startsWith("`") && part.endsWith("`"))
          return <code key={i} className="px-1 py-0.5 rounded text-[12px] font-mono"
            style={{ background: "rgba(255,255,255,0.08)", color: "#a5f3fc" }}>{part.slice(1, -1)}</code>;
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

const _KEYWORDS: Record<string, RegExp> = {
  python: /\b(def|class|return|if|elif|else|import|from|as|for|while|in|not|and|or|None|True|False|with|try|except|finally|raise|lambda|yield|pass|break|continue|self|async|await)\b/g,
  py: /\b(def|class|return|if|elif|else|import|from|as|for|while|in|not|and|or|None|True|False|with|try|except|finally|raise|lambda|yield|pass|break|continue|self|async|await)\b/g,
  js: /\b(const|let|var|function|return|if|else|for|while|in|of|new|class|extends|import|from|export|default|async|await|true|false|null|undefined|typeof|instanceof|this|try|catch|finally|throw)\b/g,
  ts: /\b(const|let|var|function|return|if|else|for|while|in|of|new|class|extends|import|from|export|default|async|await|true|false|null|undefined|typeof|instanceof|this|try|catch|finally|throw|interface|type|enum|public|private|protected|readonly)\b/g,
  typescript: /\b(const|let|var|function|return|if|else|for|while|in|of|new|class|extends|import|from|export|default|async|await|true|false|null|undefined|typeof|instanceof|this|try|catch|finally|throw|interface|type|enum|public|private|protected|readonly)\b/g,
  sql: /\b(SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|LIMIT|OFFSET|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|ALTER|DROP|INDEX|AS|AND|OR|NOT|NULL|IS|IN|LIKE|BETWEEN|DISTINCT|UNION|HAVING|CASE|WHEN|THEN|END)\b/gi,
  bash: /\b(if|then|else|elif|fi|for|while|do|done|case|esac|in|function|return|echo|export|local|read|cd|ls|grep|sed|awk|cat|sudo)\b/g,
  sh: /\b(if|then|else|elif|fi|for|while|do|done|case|esac|in|function|return|echo|export|local|read|cd|ls|grep|sed|awk|cat|sudo)\b/g,
  json: /\b(true|false|null)\b/g,
};

function highlightCode(src: string, lang: string): React.ReactNode {
  const kw = _KEYWORDS[lang?.toLowerCase()];
  if (!kw) return src;
  const TOKEN = /(\/\/.*$|#[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b\d+(?:\.\d+)?\b)/gm;
  const out: React.ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN.exec(src))) {
    if (match.index > last) {
      const seg = src.slice(last, match.index);
      const parts = seg.split(kw);
      parts.forEach((p, idx) => {
        if (idx % 2 === 0) out.push(p);
        else out.push(<span key={`kw-${last}-${idx}`} style={{ color: "#c084fc" }}>{p}</span>);
      });
    }
    const m0 = match[0];
    if (m0.startsWith("//") || m0.startsWith("#") || m0.startsWith("/*")) {
      out.push(<span key={`cm-${match.index}`} style={{ color: "#6b7280" }}>{m0}</span>);
    } else if (m0.startsWith('"') || m0.startsWith("'") || m0.startsWith("`")) {
      out.push(<span key={`st-${match.index}`} style={{ color: "#86efac" }}>{m0}</span>);
    } else {
      out.push(<span key={`nm-${match.index}`} style={{ color: "#fbbf24" }}>{m0}</span>);
    }
    last = match.index + m0.length;
  }
  if (last < src.length) {
    const seg = src.slice(last);
    const parts = seg.split(kw);
    parts.forEach((p, idx) => {
      if (idx % 2 === 0) out.push(p);
      else out.push(<span key={`kw-end-${idx}`} style={{ color: "#c084fc" }}>{p}</span>);
    });
  }
  return out;
}

function MarkdownRenderer({ content, sources, onSourceClick }: {
  content: string;
  sources?: Source[];
  onSourceClick: (s: Source) => void;
}) {
  const ic = (text: string) => <InlineContent text={text} sources={sources} onSourceClick={onSourceClick} />;
  const lines = content.split("\n");
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];

    if (raw.trimStart().startsWith("```")) {
      const lang = raw.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) { codeLines.push(lines[i]); i++; }
      i++;
      nodes.push(
        <div key={`cb-${i}`} className="my-3 rounded-xl overflow-hidden" style={{ background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.08)" }}>
          {lang && <div className="px-3 py-1 text-[10px] font-mono border-b" style={{ color: "#86868B", borderColor: "rgba(255,255,255,0.06)" }}>{lang}</div>}
          <pre className="px-4 py-3 overflow-x-auto text-[12px] font-mono leading-relaxed m-0" style={{ color: "#e5e7eb" }}><code>{highlightCode(codeLines.join("\n"), lang)}</code></pre>
        </div>
      );
      continue;
    }

    if (raw.trim() === "$$") {
      const texLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== "$$") { texLines.push(lines[i]); i++; }
      i++;
      nodes.push(<div key={`dl-${i}`} className="my-3 overflow-x-auto text-center" dangerouslySetInnerHTML={{ __html: renderLatex(texLines.join("\n"), true) }} />);
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(raw.trim())) {
      nodes.push(<hr key={`hr-${i}`} style={{ borderColor: "rgba(255,255,255,0.08)", margin: "12px 0" }} />);
      i++; continue;
    }

    const hm = raw.match(/^(#{1,3})\s+(.+)/);
    if (hm) {
      const lvl = hm[1].length;
      const sz = ["text-base", "text-[13px]", "text-[12px]"][lvl - 1];
      const mt = ["mt-5 mb-2", "mt-4 mb-1.5", "mt-3 mb-1"][lvl - 1];
      nodes.push(<p key={`h-${i}`} className={`font-semibold ${sz} ${mt} first:mt-0`} style={{ color: "#F5F5F7" }}>{ic(hm[2])}</p>);
      i++; continue;
    }

    if (raw.startsWith("> ")) {
      nodes.push(
        <div key={`bq-${i}`} className="my-2 pl-3 py-0.5" style={{ borderLeft: "3px solid var(--primary)" }}>
          <span className="text-sm italic" style={{ color: "#a3a3a3" }}>{ic(raw.slice(2))}</span>
        </div>
      );
      i++; continue;
    }

    if (/^\s*[-*]\s/.test(raw)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s/.test(lines[i])) { items.push(lines[i].replace(/^\s*[-*]\s+/, "")); i++; }
      nodes.push(
        <ul key={`ul-${i}`} className="my-2 space-y-1" style={{ paddingLeft: "1rem" }}>
          {items.map((item, j) => (
            <li key={j} className="flex gap-2 text-sm leading-relaxed">
              <span style={{ color: "#3B82F6", flexShrink: 0, marginTop: "0.35em", fontSize: "0.45em" }}>●</span>
              <span style={{ color: "#d1d1d6" }}>{ic(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s/.test(raw)) {
      const items: string[] = [];
      let start = 1;
      const sm = raw.match(/^(\d+)\./);
      if (sm) start = parseInt(sm[1]);
      while (i < lines.length && /^\d+\.\s/.test(lines[i])) { items.push(lines[i].replace(/^\d+\.\s+/, "")); i++; }
      nodes.push(
        <ol key={`ol-${i}`} className="my-2 space-y-1" style={{ paddingLeft: "0.5rem", listStyleType: "none" }}>
          {items.map((item, j) => (
            <li key={j} className="flex gap-2 text-sm leading-relaxed">
              <span style={{ color: "#3B82F6", flexShrink: 0, minWidth: "1.4em", fontVariantNumeric: "tabular-nums" }}>{start + j}.</span>
              <span style={{ color: "#d1d1d6" }}>{ic(item)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const sepRow = /^\|?[\s\-:]+\|[\s\-:|]+\|?\s*$/;
    let look = i + 1;
    while (look < lines.length && lines[look].trim() === "") look++;
    if (raw.includes("|") && look < lines.length && sepRow.test(lines[look])) {
      const rows: string[][] = [];
      const pushRow = (line: string) => {
        rows.push(line.split("|").map((c) => c.trim()).filter((_, ci, a) => ci > 0 && ci < a.length - 1));
      };
      pushRow(raw);
      i = look + 1;
      while (i < lines.length) {
        const ln = lines[i];
        if (ln.trim() === "") { i++; continue; }
        if (!ln.includes("|")) break;
        if (sepRow.test(ln)) { i++; continue; }
        pushRow(ln);
        i++;
      }
      const [head, ...body] = rows;
      nodes.push(
        <div key={`tbl-${i}`} className="table-scroll my-3" style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-card)" }}>
          <table className="w-full text-[12px]" style={{ borderCollapse: "collapse" }}>
            {head && <thead><tr style={{ background: "rgba(59,130,246,0.08)" }}>
              {head.map((c, ci) => <th key={ci} className="px-3 py-2 text-left font-semibold" style={{ color: "#93c5fd", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>{ic(c)}</th>)}
            </tr></thead>}
            <tbody>{body.map((row, ri) => (
              <tr key={ri} style={{ background: ri % 2 ? "rgba(255,255,255,0.02)" : "transparent" }}>
                {row.map((c, ci) => <td key={ci} className="px-3 py-2" style={{ color: "#d1d1d6", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>{ic(c)}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      );
      continue;
    }

    if (raw.trim() === "") { nodes.push(<div key={`sp-${i}`} className="h-2" />); i++; continue; }

    nodes.push(<p key={`p-${i}`} className="mb-0 leading-[1.7]" style={{ color: "#d1d1d6" }}>{ic(raw)}</p>);
    i++;
  }

  return <>{nodes}</>;
}

function ChatMessage({
  message,
  onSourceClick,
  onOpenSource,
  activeSource,
  onFollowUp,
  onRegenerate,
  onSuggestWebSearch,
  onFeedback,
  onEdit,
  uiLang,
  availableModels,
}: {
  message: Message;
  onSourceClick: (source: Source) => void;
  onOpenSource: (source: Source) => void;
  activeSource: string | null;
  onFollowUp?: (text: string) => void;
  onSuggestWebSearch?: () => void;
  onRegenerate?: (modelId?: string) => void;
  onFeedback?: (rating: "up" | "down") => void;
  onEdit?: (newContent: string) => void;
  uiLang: Lang;
  availableModels?: { id: string; label: string; providerLabel: string }[];
}) {
  const S = UI_STRINGS[uiLang];
  const [copied, setCopied] = useState(false);
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [webSearchSuggestionState, setWebSearchSuggestionState] = useState<"pending" | "confirmed" | "declined" | "dismissed">("pending");
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(message.content);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);
  const modelPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isEditing || !editTextareaRef.current) return;
    const el = editTextareaRef.current;
    el.focus();
    el.select();
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
    el.style.overflowY = el.scrollHeight > 300 ? "auto" : "hidden";
  }, [isEditing]);

  useEffect(() => {
    if (!modelPickerOpen) return;
    const close = (e: MouseEvent) => {
      if (modelPickerRef.current?.contains(e.target as Node)) return;
      setModelPickerOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [modelPickerOpen]);
  const copyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleCitationClick = (src: Source) => {
    if (!message.sources) return;
    const position = message.sources.indexOf(src) + 1;
    if (position <= 0) return;
    const n = sourceNumber(message.sources, src);

    if (position > 3) {
      setSourcesExpanded(true);
    }

    onOpenSource(src);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(() => {
      const elementId = `source-${message.id}-${n}`;
      const el = document.getElementById(elementId);
      if (el) {
        el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
        el.classList.add("source-card-highlight");
        setTimeout(() => {
          el.classList.remove("source-card-highlight");
        }, 800);
      }
    }, position > 3 ? 100 : 0);
  };

  if (message.role === "user") {
    const startEdit = () => { setEditValue(message.content); setIsEditing(true); };
    const cancelEdit = () => { setIsEditing(false); setEditValue(message.content); };
    const submitEdit = () => {
      const trimmed = editValue.trim();
      if (!trimmed || !onEdit || trimmed === message.content.trim()) { setIsEditing(false); return; }
      onEdit(trimmed);
      setIsEditing(false);
    };

    if (isEditing) {
      return (
        <div className="flex justify-end mb-6">
          <div className="max-w-[70%] w-full flex flex-col items-end gap-2">
            <textarea
              ref={editTextareaRef}
              value={editValue}
              onChange={(e) => {
                setEditValue(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${e.target.scrollHeight}px`;
                e.target.style.overflowY = e.target.scrollHeight > 300 ? "auto" : "hidden";
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submitEdit(); }
                if (e.key === "Escape") { e.preventDefault(); cancelEdit(); }
              }}
              rows={1}
              className="selectable-text w-full px-4 py-3 text-sm leading-relaxed resize-none outline-none"
              style={{ background: "#2C2C2E", borderRadius: "18px", color: "#F5F5F7", border: "1px solid rgba(59,130,246,0.4)", maxHeight: "300px", overflowY: "hidden" }}
            />
            <div className="flex items-center gap-2">
              <button
                onClick={cancelEdit}
                className="px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors"
                style={{ background: "rgba(255,255,255,0.06)", color: "#d1d1d6" }}
              >
                {S.editCancelBtn}
              </button>
              <button
                onClick={submitEdit}
                disabled={!editValue.trim() || editValue.trim() === message.content.trim()}
                className="px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors"
                style={{
                  background: (editValue.trim() && editValue.trim() !== message.content.trim()) ? "var(--primary)" : "rgba(255,255,255,0.06)",
                  color: (editValue.trim() && editValue.trim() !== message.content.trim()) ? "#fff" : "rgba(255,255,255,0.25)",
                  cursor: (editValue.trim() && editValue.trim() !== message.content.trim()) ? "pointer" : "not-allowed",
                }}
              >
                {S.editSendBtn}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col items-end mb-6 group/msg">
        {message.images && message.images.length > 0 && (
          <div className="max-w-[70%] mb-2 flex flex-col items-end gap-1">
            <ChatImageStrip
              images={message.images.map((img) => draftPreview(img, IMAGE_PREVIEW_MEMORY))}
              removeLabel={S.removeImage}
              attachedLabel={S.imageAttached}
              missingPreviewLabel={S.imageAttachedReload}
            />
            {!message.images.some((img) => IMAGE_PREVIEW_MEMORY[img.id]) && (
              <p className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{S.imageAttachedReload}</p>
            )}
          </div>
        )}
        <div
          className="selectable-text max-w-[70%] px-4 py-3 text-sm leading-relaxed"
          style={{ background: "#2C2C2E", borderRadius: "18px 18px 4px 18px", color: "#F5F5F7", overflowWrap: "anywhere", wordBreak: "break-word" }}
        >
          {message.content}
        </div>
        <div className="flex items-center gap-1.5 mt-1.5 mr-1 opacity-0 group-hover/msg:opacity-100 transition-opacity duration-200">
          <button
            onClick={() => copyText(message.content)}
            title={S.copyBtn} aria-label={S.copyBtn}
            className="w-7 h-7 rounded-full flex items-center justify-center transition-colors"
            style={{ background: "rgba(255,255,255,0.06)", color: "#86868B" }}
           
           
          >
            {copied ? <Check size={13} style={{ color: "#10b981" }} /> : <Copy size={13} />}
          </button>
          {onEdit && (
            <button
              onClick={startEdit}
              title={S.editPromptTitle}
              aria-label={S.editPromptAria}
              className="ui-icon-btn w-7 h-7"
              style={{ background: "rgba(255,255,255,0.06)", color: "#86868B" }}
             
             
            >
              <Pencil size={13} />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3 mb-8 group/msg">
      <LogoIcon size={24} />
      <div className="flex-1 min-w-0">
        <div className="selectable-text text-sm leading-[1.7] mb-3" style={{ color: "var(--foreground)", minHeight: message.isStreaming ? "1.7em" : undefined }}>
          <MarkdownRenderer content={message.content} sources={message.sources} onSourceClick={handleCitationClick} />
        </div>

        {message.confidence !== undefined && message.confidence !== null && message.confidence >= 0.55 && !message.isStreaming && (
          <div className="sources-enter inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-medium mb-2.5" style={{ background: "rgba(255,255,255,0.04)", border: "1px solid var(--border)", color: "var(--muted-foreground)", borderRadius: "var(--radius-control)" }} title={S.sourceMatchHint}>
            <span>{Math.round(message.confidence * 100)}% {S.sourceMatch}</span>
          </div>
        )}

        {message.suggestWebSearch && webSearchSuggestionState !== "dismissed" && onSuggestWebSearch && (
          <div
            className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl mb-3 transition-colors duration-300"
            style={{
              background: webSearchSuggestionState === "confirmed" ? "rgba(34,197,94,0.06)" : webSearchSuggestionState === "declined" ? "rgba(239,68,68,0.06)" : "rgba(59,130,246,0.06)",
              border: `1px solid ${webSearchSuggestionState === "confirmed" ? "rgba(34,197,94,0.18)" : webSearchSuggestionState === "declined" ? "rgba(239,68,68,0.18)" : "rgba(59,130,246,0.18)"}`,
            }}
          >
            {webSearchSuggestionState === "confirmed" ? (
              <Check size={13} style={{ color: "#4ade80", flexShrink: 0 }} className="animate-pop-in" />
            ) : webSearchSuggestionState === "declined" ? (
              <XIcon size={13} style={{ color: "#f87171", flexShrink: 0 }} className="animate-pop-in" />
            ) : (
              <Globe size={13} style={{ color: "#93c5fd", flexShrink: 0 }} />
            )}
            <p className="flex-1 text-[12px]" style={{ color: "#c7c7cc" }}>
              {webSearchSuggestionState === "confirmed" ? S.webSearchSuggestionConfirmed : webSearchSuggestionState === "declined" ? S.webSearchSuggestionDeclined : S.webSearchSuggestion}
            </p>
            {webSearchSuggestionState === "pending" && (
              <div className="flex gap-1.5 shrink-0">
                <button
                  onClick={() => {
                    setWebSearchSuggestionState("confirmed");
                    onSuggestWebSearch();
                    setTimeout(() => setWebSearchSuggestionState("dismissed"), 1400);
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium"
                  style={{ background: "rgba(59,130,246,0.18)", color: "#93c5fd" }}
                >
                  {S.webSearchSuggestionYes}
                </button>
                <button
                  onClick={() => {
                    setWebSearchSuggestionState("declined");
                    setTimeout(() => setWebSearchSuggestionState("dismissed"), 1400);
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium"
                  style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}
                >
                  {S.webSearchSuggestionNo}
                </button>
              </div>
            )}
          </div>
        )}

        {!message.isStreaming && message.sources && message.sources.length > 0 && (() => {
          const SHOW = 3;
          const visible = sourcesExpanded ? message.sources : message.sources.slice(0, SHOW);
          const hidden = message.sources.length - SHOW;
          return (
            <div className="mt-3 sources-enter">
              <div className="flex flex-wrap gap-2">
                {visible.map((src) => {
                  const n = sourceNumber(message.sources!, src);
                  return (
                    <SourceChip
                      key={src.id}
                      id={`source-${message.id}-${n}`}
                      source={src}
                      onClick={() => onSourceClick(src)}
                      active={activeSource === src.id}
                      number={n}
                    />
                  );
                })}
                {!sourcesExpanded && hidden > 0 && (
                  <button
                    onClick={() => setSourcesExpanded(true)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] transition-opacity"
                    style={{ background: "rgba(28,28,30,0.9)", border: "1px solid rgba(255,255,255,0.07)", color: "#86868B" }}
                  >
                    <ChevronDown size={10} />
                    {S.moreSources(hidden)}
                  </button>
                )}
                {sourcesExpanded && hidden > 0 && (
                  <button
                    onClick={() => setSourcesExpanded(false)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] transition-opacity"
                    style={{ background: "rgba(28,28,30,0.9)", border: "1px solid rgba(255,255,255,0.07)", color: "#86868B" }}
                  >
                    <ChevronDown size={10} style={{ transform: "rotate(180deg)" }} />
                    {S.collapseSources}
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {message.webSources && message.webSources.length > 0 && !message.isStreaming && (
          <div className="mt-3">
            <div className="flex items-center gap-1.5 mb-2">
              <Globe size={10} style={{ color: "#86868B" }} />
              <span className="text-[11px]" style={{ color: "#86868B" }}>{S.webSourcesLabel}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {message.webSources.map((src, i) => (
                <a
                  key={i}
                  href={src.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] transition-opacity"
                  style={{
                    background: "rgba(59,130,246,0.07)",
                    border: "1px solid rgba(59,130,246,0.2)",
                    color: "#93C5FD",
                    textDecoration: "none",
                    maxWidth: 200,
                  }}
                  title={src.title}
                 
                 
                >
                  <Globe size={10} style={{ flexShrink: 0 }} />
                  <span className="truncate">{src.domain}</span>
                  <ExternalLink size={9} style={{ flexShrink: 0, opacity: 0.6 }} />
                </a>
              ))}
            </div>
          </div>
        )}

        {message.followUps && message.followUps.length > 0 && !message.isStreaming && (
          <div className="mt-3 flex flex-wrap gap-2">
            {message.followUps.map((f, idx) => (
              <button
                key={idx}
                onClick={() => onFollowUp?.(f)}
                className="px-3 py-1.5 rounded-full text-[11px] transition-opacity"
                style={{ background: "rgba(59,130,246,0.10)", border: "1px solid rgba(59,130,246,0.28)", color: "var(--foreground)" }}
              >
                {f}
              </button>
            ))}
          </div>
        )}

        <div
          className="mt-2 flex items-center gap-3 opacity-0 group-hover/msg:opacity-100 transition-opacity duration-200"
          style={message.feedback ? { opacity: 1 } : undefined}
        >
          <button
            onClick={() => copyText(message.content)}
            className="flex items-center gap-1.5"
            style={{ color: "#86868B" }}
           
           
          >
            {copied ? <Check size={11} style={{ color: "#10b981" }} /> : <Copy size={11} />}
            <span className="text-[10px]">{copied ? S.copiedBtn : S.copyBtn}</span>
          </button>
          {onFeedback && !message.isStreaming && (
            <>
              <button
                onClick={() => onFeedback("up")}
                title={S.feedbackGoodTitle}
                style={{ color: message.feedback === "up" ? "#10b981" : "#86868B" }}
              >
                <ThumbsUp size={11} fill={message.feedback === "up" ? "#10b981" : "none"} />
              </button>
              <button
                onClick={() => onFeedback("down")}
                title={S.feedbackBadTitle}
                style={{ color: message.feedback === "down" ? "#f87171" : "#86868B" }}
              >
                <ThumbsDown size={11} fill={message.feedback === "down" ? "#f87171" : "none"} />
              </button>
            </>
          )}
          {onRegenerate && !message.isStreaming && (
            <div className="relative flex items-center" ref={modelPickerRef}>
              <button
                onClick={() => onRegenerate()}
                title={S.regenerateTitle}
                className="flex items-center gap-1.5"
                style={{ color: "#86868B" }}
              >
                <RotateCcw size={11} />
                <span className="text-[10px]">{S.regenerateBtn}</span>
              </button>
              {availableModels && availableModels.length > 0 && (
                <button
                  onClick={() => setModelPickerOpen((v) => !v)}
                  title={S.regenerateWithModelTitle}
                  className="ml-0.5 flex items-center"
                  style={{ color: modelPickerOpen ? "#d1d1d6" : "#86868B" }}
                 
                 
                >
                  <ChevronDown size={11} />
                </button>
              )}
              {modelPickerOpen && (
                <div
                  className="absolute left-0 bottom-full mb-2 rounded-xl overflow-hidden z-50 py-1 scrollbar-thin"
                  style={{ minWidth: 200, maxHeight: 260, overflowY: "auto", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
                >
                  <div className="px-3 py-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                    <p className="text-[9px] font-semibold tracking-wider uppercase" style={{ color: "var(--muted-foreground)" }}>{S.regenerateModelMenuHeader}</p>
                  </div>
                  {availableModels.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => { setModelPickerOpen(false); onRegenerate(m.id); }}
                      className="ui-menu-item w-full flex items-center justify-between gap-2 px-3 py-2 text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <span className="truncate">{m.label}</span>
                      <span className="text-[9px] shrink-0" style={{ color: "rgba(134,134,139,0.6)" }}>{m.providerLabel}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RAGProcessing({ step, label, sources, uiLang }: { step: string; label?: string; sources: string[]; uiLang: Lang }) {
  const S = UI_STRINGS[uiLang];
  const fallback: Record<string, string> = {
    "web-search": S.stepWebSearch(""),
    embedding: S.stepEmbedding(""),
    searching: S.stepSearching(""),
    filtering: S.stepFiltering,
    generating: S.stepGenerating,
  };
  return (
    <WaitingIndicator
      stepLabel={label || fallback[step] || step}
      sources={sources}
      readingLabel={S.readingFile}
      moreLabel={S.moreSources}
      collapseLabel={S.collapseSources}
    />
  );
}

function useTypewriter(phrases: string[], speed = 60, pause = 3200) {
  const [displayed, setDisplayed] = useState("");
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [charIdx, setCharIdx] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const current = phrases[phraseIdx] || "";
    if (!current) return;
    if (!deleting) {
      if (charIdx < current.length) {
        const t = setTimeout(() => setCharIdx((c) => c + 1), speed);
        setDisplayed(current.slice(0, charIdx + 1));
        return () => clearTimeout(t);
      } else {
        const t = setTimeout(() => setDeleting(true), pause);
        return () => clearTimeout(t);
      }
    } else {
      if (charIdx > 0) {
        const t = setTimeout(() => setCharIdx((c) => c - 1), speed / 2);
        setDisplayed(current.slice(0, charIdx - 1));
        return () => clearTimeout(t);
      } else {
        setDeleting(false);
        setPhraseIdx((p) => (p + 1) % phrases.length);
      }
    }
  }, [charIdx, deleting, phraseIdx, phrases, speed, pause]);

  return displayed;
}

const _SOURCE_SENSITIVITY_BADGE: Record<string, { label: string; color: string; bg: string }> = {
  public: { label: "Public", color: "#86efac", bg: "rgba(34,197,94,0.12)" },
  confidential: { label: "Confidential", color: "#fcd34d", bg: "rgba(245,158,11,0.15)" },
  secret: { label: "Secret", color: "#f87171", bg: "rgba(239,68,68,0.15)" },
};


function SourcePanel({ source, uiLang = "vi", onClose, onOpenDoc, onViewInApp }: { source: Source; uiLang?: Lang; onClose: () => void; onOpenDoc?: (title: string) => void; onViewInApp?: (doc: { document_id: string; source: string; openAtPage?: number }) => void }) {
  const [note, setNote] = useState<{ kind: "loading" | "ready" | "error"; text?: string }>({ kind: "loading" });
  useEffect(() => {
    if (!source.documentId) { setNote({ kind: "error" }); return; }
    let cancelled = false;
    setNote({ kind: "loading" });
    fetch("/chat/source-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ document_id: source.documentId, lang: uiLang }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data: { summary?: string }) => {
        if (!cancelled) setNote(data.summary ? { kind: "ready", text: data.summary } : { kind: "error" });
      })
      .catch(() => { if (!cancelled) setNote({ kind: "error" }); });
    return () => { cancelled = true; };
  }, [source.documentId, uiLang]);
  const S = UI_STRINGS[uiLang];
  const NS = { heading: S.summaryHeading, loading: S.summaryLoading, error: S.summaryError };
  const badge = source.sensitivity && source.sensitivity !== "internal" && _SOURCE_SENSITIVITY_BADGE[source.sensitivity]
    ? {
        ..._SOURCE_SENSITIVITY_BADGE[source.sensitivity],
        label: source.sensitivity === "public" ? S.sensitivityPublic : source.sensitivity === "confidential" ? S.sensitivityConfidential : S.sensitivitySecret,
      }
    : source.sensitivity === "internal"
      ? { label: S.sensitivityInternal, color: "#93c5fd", bg: "rgba(59,130,246,0.12)" }
      : null;
  return (
    <SourceDrawer
      source={source}
      labels={{
        close: S.closePanel,
        page: S.pageLabel,
        matchBar: S.sourceMatchBar,
        matchHint: S.sourceMatchHint,
        excerpt: S.retrievedExcerpt,
        openFull: S.openFullDocument,
        copy: S.copyExcerpt,
        copied: S.copiedExcerpt,
        summaryHeading: NS.heading,
        summaryLoading: NS.loading,
        summaryError: NS.error,
      }}
      icon={<SourceIcon type={source.type} />}
      matchColor={matchColor}
      sensitivityBadge={badge}
      note={note}
      onClose={onClose}
      onOpenDoc={onOpenDoc}
      onViewInApp={onViewInApp}
      renderNote={(content) => <MarkdownRenderer content={content} onSourceClick={() => {}} />}
    />
  );
}

function TypewriterSubtitle({ uiLang }: { uiLang: Lang }) {
  const reduced = usePrefersReducedMotion();
  const phrases = UI_STRINGS[uiLang].typewriterPhrases as unknown as string[];
  const text = useTypewriter(reduced ? [UI_STRINGS[uiLang].emptyStateTitle] : phrases);
  return (
    <p
      className="font-semibold tracking-tight text-center select-none"
      style={{
        fontSize: "1.5rem",
        lineHeight: 1.3,
        minHeight: "1.4em",
        textAlign: "center",
        color: "var(--foreground)",
      }}
    >
      {reduced ? UI_STRINGS[uiLang].emptyStateTitle : text}
      {!reduced && (
        <span
          className="inline-block w-[2px] ml-1 align-middle"
          style={{ height: "0.95em", background: "var(--primary)" }}
        />
      )}
    </p>
  );
}

function EmptyState({ onSuggestion, suggestions, loadingSuggestions, uiLang }: {
  onSuggestion: (text: string) => void;
  suggestions: Suggestion[];
  loadingSuggestions: boolean;
  uiLang: Lang;
}) {
  const S = UI_STRINGS[uiLang];
  return (
    <div className="min-h-full flex flex-col items-center justify-center gap-8 px-6 pt-6 pb-14">
      <div className="w-full max-w-2xl flex items-center justify-center" style={{ minHeight: 64 }}>
        <TypewriterSubtitle uiLang={uiLang} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-xl">
        {loadingSuggestions
          ? [...Array(4)].map((_, i) => (
              <div key={i} className="flex flex-col gap-3 p-4" style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: "var(--radius-card)" }}>
                <div className="w-7 h-7" style={{ background: "rgba(59,130,246,0.12)", borderRadius: "var(--radius-control)" }} />
                <div className="h-2.5 w-3/4" style={{ background: "rgba(255,255,255,0.10)", borderRadius: "var(--radius-control)" }} />
                <div className="h-2 w-1/2" style={{ background: "rgba(255,255,255,0.06)", borderRadius: "var(--radius-control)" }} />
              </div>
            ))
          : suggestions.length === 0
            ? (
              <p className="col-span-full text-center text-[13px]" style={{ color: "var(--muted-foreground)" }}>{S.emptyKbHint}</p>
            )
          : suggestions.map((s, i) => {
              const Icon = SUGGESTION_ICONS[i % SUGGESTION_ICONS.length];
              return (
                <button
                  key={i}
                  onClick={() => onSuggestion(s.title)}
                  className="ui-row group flex flex-col gap-2 p-4 text-left"
                  style={{
                    background: "var(--card)",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-card)",
                  }}
                >
                  <div
                    className="w-7 h-7 flex items-center justify-center"
                    style={{ background: "rgba(59,130,246,0.1)", color: "var(--primary)", borderRadius: "var(--radius-control)" }}
                  >
                    <Icon size={14} />
                  </div>
                  <div>
                    <p className="text-[13px] font-medium" style={{ color: "var(--foreground)" }}>{s.title}</p>
                    <p className="text-[11px] mt-0.5" style={{ color: "var(--muted-foreground)" }}>{s.subtitle}</p>
                  </div>
                </button>
              );
            })}
      </div>
    </div>
  );
}

function jobStatusLabel(status: UploadJob["status"], S: typeof UI_STRINGS.vi): string {
  const map: Record<UploadJob["status"], string> = {
    queued: S.jobQueued,
    extracting: S.jobExtracting,
    chunking: S.jobChunking,
    embedding: S.jobEmbedding,
    completed: S.jobCompleted,
    failed: S.jobFailed,
  };
  return map[status];
}

function SyncPanel({ onUploaded, onToast, targetCollection = "default", collections = [], lang = "vi" }: {
  onUploaded: (job: UploadJob) => void;
  onToast: (msg: string, type: Toast["type"]) => void;
  targetCollection?: string;
  collections?: Collection[];
  lang?: Lang;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const existingUploadRef = useRef<HTMLInputElement>(null);
  const syncMenuRef = useRef<HTMLDivElement>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState({ done: 0, total: 0 });
  const [syncMenu, setSyncMenu] = useState<null | "choose" | "existing">(null);
  const [existingTarget, setExistingTarget] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [nameDialog, setNameDialog] = useState<{ open: boolean; value: string }>({ open: false, value: "" });
  const [multiSyncGroups, setMultiSyncGroups] = useState<{ collection: string; files: File[] }[] | null>(null);
  const [multiSyncing, setMultiSyncing] = useState(false);
  const [sensitivity, setSensitivity] = useState<"public" | "internal" | "confidential" | "secret">("internal");
  const [duplicateQueue, setDuplicateQueue] = useState<{ files: File[]; collection: string; existingNames: string[] } | null>(null);

  useEffect(() => {
    if (!syncMenu) return;
    const close = (e: MouseEvent) => {
      if (syncMenuRef.current && !syncMenuRef.current.contains(e.target as Node)) setSyncMenu(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [syncMenu]);

  const doUpload = async (files: File[], collection: string, force = false) => {
    const duplicates: { file: File; existingName: string }[] = [];
    for (const file of files) {
      const form = new FormData();
      form.append("file", file);
      form.append("collection", collection);
      form.append("sensitivity", sensitivity);
      if (force) form.append("force", "true");
      onToast(UI_STRINGS[lang].uploadingShort(file.name), "info");
      try {
        const res = await fetch("/ingest/upload", { method: "POST", body: form });
        if (res.status === 409) {
          const body = await res.json().catch(() => ({}));
          duplicates.push({ file, existingName: body?.detail?.filename || file.name });
          onToast(UI_STRINGS[lang].duplicateSkipped(file.name), "info");
          continue;
        }
        if (!res.ok) { onToast(UI_STRINGS[lang].uploadFailedShort(file.name), "error"); continue; }
        const data = await res.json();
        onUploaded({ jobId: data.job_id, filename: file.name, status: "queued" });
        setSyncProgress((p) => ({ ...p, done: p.done + 1 }));
      } catch { onToast(UI_STRINGS[lang].uploadFailedShort(file.name), "error"); }
    }
    if (duplicates.length > 0) {
      setDuplicateQueue({
        files: duplicates.map((d) => d.file),
        collection,
        existingNames: duplicates.map((d) => d.existingName),
      });
    }
  };

  const handleFiles = (files: FileList | null) => {
    if (!files) return;
    const valid = Array.from(files).filter((f) => /\.(pdf|png|jpg|jpeg|docx|xlsx|csv)$/i.test(f.name));
    doUpload(valid, targetCollection);
  };

  const handleFolderPicked = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const valid = Array.from(files).filter((f) => /\.(pdf|png|jpg|jpeg|docx|xlsx|csv)$/i.test(f.name));
    if (!valid.length) { onToast("No supported files found in folder", "error"); return; }

    const groups = groupFilesByFolderPath(valid);
    if (groups.length > 1) {
      setMultiSyncGroups(groups);
      return;
    }

    setPendingFiles(valid);
    setNameDialog({ open: true, value: groups[0]?.collection || "New Folder" });
  };

  const confirmNewFolder = async () => {
    const name = nameDialog.value.trim();
    if (!name) return;
    setNameDialog({ open: false, value: "" });
    setSyncing(true);
    setSyncProgress({ done: 0, total: pendingFiles.length });
    await doUpload(pendingFiles, name);
    setSyncing(false);
    setPendingFiles([]);
  };

  const confirmMultiSync = async () => {
    if (!multiSyncGroups) return;
    const groups = multiSyncGroups;
    setMultiSyncGroups(null);
    setMultiSyncing(true);
    const total = groups.reduce((sum, g) => sum + g.files.length, 0);
    setSyncing(true);
    setSyncProgress({ done: 0, total });
    for (const g of groups) {
      await doUpload(g.files, g.collection);
    }
    setSyncing(false);
    setMultiSyncing(false);
  };

  const handleExistingUpload = async (files: FileList | null) => {
    if (!files || !existingTarget) return;
    const valid = Array.from(files).filter((f) => /\.(pdf|png|jpg|jpeg|docx|xlsx|csv)$/i.test(f.name));
    if (!valid.length) return;
    setSyncing(true);
    setSyncProgress({ done: 0, total: valid.length });
    await doUpload(valid, existingTarget);
    setSyncing(false);
    setSyncMenu(null);
    setExistingTarget("");
  };

  const T = UI_STRINGS[lang];
  const otherCollections = collections.filter((c) => c.name !== "default");

  return (
    <div className="mx-3 mb-2 flex flex-col gap-1.5">
      <input ref={fileInputRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.csv" multiple className="hidden"
        onChange={(e) => handleFiles(e.target.files)} />
      <input ref={folderInputRef} type="file" className="hidden" {...({ webkitdirectory: "" } as object)}
        onChange={(e) => handleFolderPicked((e.target as HTMLInputElement).files)} />
      <input ref={existingUploadRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.csv" multiple className="hidden"
        onChange={(e) => handleExistingUpload(e.target.files)} />

      {targetCollection !== "default" && (
        <p className="text-[10px] px-1 pb-0.5" style={{ color: "var(--muted-foreground)" }}>
          → <span style={{ color: "#93c5fd" }}>{targetCollection}</span>
        </p>
      )}

      <div className="flex items-center gap-1.5 px-1 pb-0.5">
        <span className="text-[10px]" style={{ color: "rgba(134,134,139,0.6)" }}>{T.sensitivityLabel}:</span>
        <select
          value={sensitivity}
          onChange={(e) => setSensitivity(e.target.value as typeof sensitivity)}
          className="text-[10px] rounded-md px-1.5 py-0.5 outline-none"
          style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "#c7c7cc" }}
        >
          <option value="public" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{T.sensitivityPublic}</option>
          <option value="internal" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{T.sensitivityInternal}</option>
          <option value="confidential" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{T.sensitivityConfidential}</option>
          <option value="secret" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{T.sensitivitySecret}</option>
        </select>
      </div>

      <button
        onClick={() => fileInputRef.current?.click()}
        className="flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] font-medium transition-opacity duration-200"
        style={{ border: "1px dashed rgba(255,255,255,0.1)", color: "#86868B" }}
       
       
      >
        <Upload size={12} />
        {T.uploadFiles}
      </button>

      <div className="relative" ref={syncMenuRef}>
        <button
          onMouseDown={() => { if (!syncing) setSyncMenu((m) => (m ? null : "choose")); }}
          disabled={syncing}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[11px] font-medium transition-opacity duration-200"
          style={{
            border: "1px solid rgba(59,130,246,0.25)",
            color: syncing ? "#86868B" : "#93c5fd",
            background: "rgba(59,130,246,0.06)",
            cursor: syncing ? "not-allowed" : "pointer",
          }}
        >
          {syncing
            ? <><RefreshCw size={12} className="animate-spin" />{T.syncing(syncProgress.done, syncProgress.total)}</>
            : <><FolderOpen size={12} />{T.syncFolder}</>
          }
        </button>

        {syncMenu === "choose" && (
          <div className="absolute bottom-full left-0 right-0 mb-1.5 rounded-xl overflow-hidden"
            style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", zIndex: 60, boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}>
            <button
              onMouseDown={(e) => { e.stopPropagation(); setSyncMenu("existing"); setExistingTarget(""); }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-[11px] transition-colors"
              style={{ color: "#c7c7cc" }}
             
             
            >
              <FolderOpen size={12} style={{ color: "#93c5fd" }} />
              {T.addToExisting}
            </button>
            <div style={{ height: 1, background: "rgba(255,255,255,0.05)" }} />
            <button
              onMouseDown={(e) => { e.stopPropagation(); setSyncMenu(null); setTimeout(() => folderInputRef.current?.click(), 0); }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-[11px] transition-colors"
              style={{ color: "#c7c7cc" }}
             
             
            >
              <Plus size={12} style={{ color: "#86efac" }} />
              {T.createNewFolder}
            </button>
          </div>
        )}

        {syncMenu === "existing" && (
          <div className="absolute bottom-full left-0 right-0 mb-1.5 rounded-xl p-2"
            style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", zIndex: 60, boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}>
            <div className="flex items-center justify-between mb-1.5 px-1">
              <p className="text-[10px]" style={{ color: "rgba(134,134,139,0.7)" }}>{T.selectTargetFolder}</p>
              <button onMouseDown={() => setSyncMenu("choose")} className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{T.back}</button>
            </div>
            <div className="flex flex-col gap-0.5 max-h-36 overflow-y-auto scrollbar-thin mb-2">
              {otherCollections.length === 0
                ? <p className="text-[10px] px-2 py-1" style={{ color: "var(--muted-foreground)" }}>{T.noFoldersYet}</p>
                : otherCollections.map((c) => (
                  <button
                    key={c.name}
                    onMouseDown={() => setExistingTarget(c.name)}
                    className="flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] text-left transition-colors"
                    style={{ background: existingTarget === c.name ? "rgba(59,130,246,0.2)" : "transparent", color: existingTarget === c.name ? "#93c5fd" : "#c7c7cc" }}
                  >
                    <span className="flex items-center gap-1.5"><FolderOpen size={10} />{c.name}</span>
                    <span style={{ color: "var(--muted-foreground)", fontSize: 9 }}>{S.kbDocs(c.doc_count)}</span>
                  </button>
                ))
              }
            </div>
            <button
              disabled={!existingTarget}
              onMouseDown={() => existingUploadRef.current?.click()}
              className="w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[11px] font-medium transition-opacity"
              style={{
                background: existingTarget ? "rgba(59,130,246,0.25)" : "rgba(255,255,255,0.04)",
                color: existingTarget ? "#93c5fd" : "rgba(134,134,139,0.4)",
                cursor: existingTarget ? "pointer" : "not-allowed",
              }}
            >
              <Upload size={10} />
              {existingTarget ? T.uploadTo(existingTarget) : T.selectFolderFirst}
            </button>
          </div>
        )}
      </div>

      {nameDialog.open && (
        <div className="fixed inset-0 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.6)", zIndex: 200 }}>
          <div className="rounded-2xl p-5 w-72" style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 60px rgba(0,0,0,0.7)" }}>
            <p className="text-[13px] font-semibold mb-1" style={{ color: "#f5f5f7" }}>{T.nameThisFolder}</p>
            <p className="text-[11px] mb-4" style={{ color: "rgba(134,134,139,0.7)" }}>
              {T.filesWillUpload(pendingFiles.length)}
            </p>
            <input
              value={nameDialog.value}
              onChange={(e) => setNameDialog((d) => ({ ...d, value: e.target.value }))}
              onKeyDown={(e) => { if (e.key === "Enter") confirmNewFolder(); if (e.key === "Escape") { setNameDialog({ open: false, value: "" }); setPendingFiles([]); } }}
              autoFocus
              className="w-full text-[12px] rounded-xl px-3 py-2 mb-4 outline-none"
              style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "#f5f5f7" }}
              placeholder={T.folderNamePlaceholder}
            />
            <div className="flex gap-2">
              <button
                onClick={() => { setNameDialog({ open: false, value: "" }); setPendingFiles([]); }}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium"
                style={{ background: "rgba(255,255,255,0.06)", color: "#86868B" }}
              >
                {T.cancel}
              </button>
              <button
                onClick={confirmNewFolder}
                disabled={!nameDialog.value.trim()}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium transition-opacity"
                style={{ background: "#3B82F6", color: "white", opacity: nameDialog.value.trim() ? 1 : 0.4 }}
              >
                {T.upload}
              </button>
            </div>
          </div>
        </div>
      )}

      {multiSyncGroups && (
        <div className="fixed inset-0 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.6)", zIndex: 200 }}>
          <div className="rounded-2xl p-5 w-80" style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 60px rgba(0,0,0,0.7)" }}>
            <p className="text-[13px] font-semibold mb-1" style={{ color: "#f5f5f7" }}>{T.multiSyncTitle}</p>
            <p className="text-[11px] mb-3" style={{ color: "rgba(134,134,139,0.7)" }}>
              {T.multiSyncDesc(multiSyncGroups.length)}
            </p>
            <div className="flex flex-col gap-1 mb-4 max-h-52 overflow-y-auto scrollbar-thin">
              {multiSyncGroups.map((g) => (
                <div
                  key={g.collection}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px]"
                  style={{ background: "rgba(255,255,255,0.04)", color: "#c7c7cc" }}
                >
                  <span className="flex items-center gap-1.5 truncate"><FolderOpen size={11} style={{ color: "#93c5fd" }} />{g.collection}</span>
                  <span style={{ color: "rgba(134,134,139,0.6)", fontSize: 10 }} className="shrink-0 ml-2">{T.multiSyncFileCount(g.files.length)}</span>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setMultiSyncGroups(null)}
                disabled={multiSyncing}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium"
                style={{ background: "rgba(255,255,255,0.06)", color: "#86868B" }}
              >
                {T.cancel}
              </button>
              <button
                onClick={confirmMultiSync}
                disabled={multiSyncing}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium transition-opacity"
                style={{ background: "#3B82F6", color: "white", opacity: multiSyncing ? 0.4 : 1 }}
              >
                {T.multiSyncConfirmBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {duplicateQueue && (
        <div className="fixed inset-0 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.6)", zIndex: 200 }}>
          <div className="rounded-2xl p-5 w-80" style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 60px rgba(0,0,0,0.7)" }}>
            <p className="text-[13px] font-semibold mb-1" style={{ color: "#f5f5f7" }}>{T.duplicateTitle}</p>
            <p className="text-[11px] mb-3" style={{ color: "rgba(134,134,139,0.7)" }}>
              {T.duplicateDesc(duplicateQueue.files.length)}
            </p>
            <div className="flex flex-col gap-1 mb-4 max-h-40 overflow-y-auto scrollbar-thin">
              {duplicateQueue.files.map((f, i) => (
                <div key={i} className="px-2.5 py-1.5 rounded-lg text-[11px] truncate" style={{ background: "rgba(255,255,255,0.04)", color: "#c7c7cc" }}>
                  {f.name}
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setDuplicateQueue(null)}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium"
                style={{ background: "rgba(255,255,255,0.06)", color: "#86868B" }}
              >
                {T.duplicateSkipAll}
              </button>
              <button
                onClick={() => {
                  const { files, collection } = duplicateQueue;
                  setDuplicateQueue(null);
                  doUpload(files, collection, true);
                }}
                className="flex-1 px-3 py-1.5 rounded-xl text-[11px] font-medium"
                style={{ background: "#3B82F6", color: "white" }}
              >
                {T.duplicateUploadAnyway}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const STATUS_FALLBACK_PCT: Record<UploadJob["status"], number> = {
  queued: 0, extracting: 10, chunking: 55, embedding: 65, completed: 100, failed: 100,
};

function JobBadge({ job, onCancel, uiLang }: { job: UploadJob; onCancel?: () => void; uiLang: Lang }) {
  const S = UI_STRINGS[uiLang];
  const pct = job.progress ?? STATUS_FALLBACK_PCT[job.status];
  const isRunning = !["completed", "failed"].includes(job.status);
  const isStuck = isRunning && !!job.progressAt && (Date.now() - job.progressAt > 2 * 60 * 1000);
  const color = job.status === "completed" ? "#10b981" : job.status === "failed" ? "#ef4444" : isStuck ? "#f59e0b" : "#3B82F6";
  const icon = job.status === "completed"
    ? <CheckCircle size={11} style={{ color: "#10b981" }} />
    : job.status === "failed"
    ? <AlertCircle size={11} style={{ color: "#ef4444" }} />
    : isStuck
    ? <AlertCircle size={11} style={{ color: "#f59e0b" }} />
    : <Loader size={11} className="animate-spin" style={{ color: "#3B82F6" }} />;

  return (
    <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg mx-3 mb-1"
      style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
      {icon}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-1">
          <p className="text-[11px] truncate max-w-[110px]" style={{ color: isRunning ? "#d1d1d6" : color }}>
            {job.filename}
          </p>
          <span className="text-[10px] shrink-0 ml-1" style={{ color }}>
            {pct}%
          </span>
        </div>
        <div className="h-[3px] rounded-full w-full" style={{ background: "rgba(255,255,255,0.07)" }}>
          <div
            className="h-[3px] rounded-full transition-opacity duration-500"
            style={{
              width: `${pct}%`,
              background: job.status === "failed"
                ? "#ef4444"
                : isStuck
                ? "#f59e0b"
                : job.status === "completed" ? "#10b981" : "var(--primary)",
            }}
          />
        </div>
        <p className="text-[10px] mt-0.5" style={{ color: isStuck ? "#f59e0b" : "rgba(134,134,139,0.6)" }}>
          {isStuck ? S.jobStuck : jobStatusLabel(job.status, S)}
        </p>
      </div>
      {isRunning && onCancel && (
        <button
          onClick={onCancel}
          title={S.cancelJob} aria-label={S.cancelJob}
          className="shrink-0 rounded p-0.5 transition-colors"
          style={{ color: "var(--muted-foreground)" }}
         
         
        >
          <X size={11} />
        </button>
      )}
    </div>
  );
}

function ToastContainer({ toasts, onDismiss, uiLang }: { toasts: Toast[]; onDismiss: (id: string) => void; uiLang: Lang }) {
  const S = UI_STRINGS[uiLang];
  return (
    <div className="fixed bottom-6 right-6 z-[100] flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="animate-toast-in flex items-center gap-2.5 px-4 py-3 pointer-events-auto"
          style={{
            background: "var(--card)",
            border: `1px solid ${t.type === "success" ? "rgba(16,185,129,0.35)" : t.type === "error" ? "rgba(239,68,68,0.35)" : "rgba(59,130,246,0.35)"}`,
            borderRadius: "var(--radius-card)",
          }}
        >
          {t.type === "success"
            ? <CheckCircle size={14} style={{ color: "#10b981", flexShrink: 0 }} />
            : t.type === "error"
            ? <AlertCircle size={14} style={{ color: "#ef4444", flexShrink: 0 }} />
            : <Loader size={14} className="animate-spin shrink-0" style={{ color: "var(--primary)" }} />}
          <span className="text-[12px] font-medium" style={{ color: "var(--foreground)" }}>
            {t.msg}
          </span>
          <button type="button" onClick={() => onDismiss(t.id)} aria-label={S.closePanel} className="ui-icon-btn ml-2 shrink-0 w-6 h-6">
            <X size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}

export const GROQ_MODELS = [
  { id: "llama-3.3-70b-versatile",                   label: "Llama 3.3 · 70B",    note: "280 t/s" },
  { id: "openai/gpt-oss-20b",                        label: "GPT-OSS · 20B",       note: "1000 t/s" },
  { id: "meta-llama/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout · 17B", note: "New" },
  { id: "qwen/qwen3-32b",                            label: "Qwen3 · 32B",          note: "60 RPM" },
  { id: "llama-3.1-8b-instant",                      label: "Llama 3.1 · 8B",       note: "560 t/s" },
];

const OPENAI_MODELS = [
  { id: "gpt-4o",                  label: "GPT-4o",          note: "Omni" },
  { id: "gpt-4o-mini",             label: "GPT-4o Mini",     note: "Fast" },
  { id: "o1-mini",                 label: "o1-Mini",         note: "Reason" },
];

const GEMINI_MODELS = [
  { id: "gemini-2.5-flash",     label: "Gemini 2.5 Flash",  note: "Latest" },
  { id: "gemini-2.0-flash",     label: "Gemini 2.0 Flash",  note: "Stable" },
  { id: "gemini-2.0-flash-lite",label: "Gemini 2.0 Lite",   note: "Fast"   },
];

const OPENROUTER_MODELS_FALLBACK = [
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free",           label: "Nemotron Ultra 550B", note: "1M ctx" },
  { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", label: "Nemotron Nano 30B",   note: "Reason" },
  { id: "poolside/laguna-m.1:free",                          label: "Laguna M.1",           note: "262K" },
  { id: "cohere/north-mini-code:free",                       label: "North Mini Code",       note: "Code" },
];

const OPENROUTER_MODELS = OPENROUTER_MODELS_FALLBACK;

export const CEREBRAS_MODELS = [
  { id: "gpt-oss-120b", label: "GPT-OSS 120B", note: "3000 t/s" },
  { id: "gemma-4-31b",  label: "Gemma 4 31B",  note: "1850 t/s" },
  { id: "zai-glm-4.7",  label: "Z.ai GLM 4.7", note: "355B"     },
];

const ANTHROPIC_MODELS = [
  { id: "claude-opus-4-8",                label: "Claude Opus 4.8",   note: "Best"     },
  { id: "claude-sonnet-5",                label: "Claude Sonnet 5",   note: "Fast"     },
  { id: "claude-haiku-4-5-20251001",      label: "Claude Haiku 4.5",  note: "Cheapest" },
];

const MODEL_MIGRATIONS: Record<string, string> = {
  "llama3-8b-8192":                     "llama-3.1-8b-instant",
  "mixtral-8x7b-32768":                 "llama-3.3-70b-versatile",
  "llama3-70b-8192":                    "llama-3.3-70b-versatile",
  "gemini-2.5-flash-preview-05-20":     "gemini-2.5-flash",
  "gemini-2.5-flash-preview-04-17":     "gemini-2.5-flash",
  "gemini-2.5-pro-preview-06-05":       "gemini-2.5-flash",
  "gemini-1.5-flash":                   "gemini-2.0-flash",
  "gemini-1.5-pro":                     "gemini-2.0-flash",
  "qwen/qwen-2.5-72b-instruct:free":    "nvidia/nemotron-3-ultra-550b-a55b:free",
  "microsoft/phi-4-reasoning:free":     "nvidia/nemotron-3-ultra-550b-a55b:free",
  "google/gemma-3-27b-it:free":         "nvidia/nemotron-3-ultra-550b-a55b:free",
  "llama3.1-8b":                        "gpt-oss-120b",
  "llama3.1-70b":                       "gpt-oss-120b",
  "llama-3.3-70b":                      "gpt-oss-120b",
};

export function migrateModel(id: string): string {
  return MODEL_MIGRATIONS[id] ?? id;
}

const LOCAL_MODELS = [
  { id: "gemma3:4b",        label: "Gemma 3 · 4B",    note: "Fast"   },
  { id: "gemma2:9b",        label: "Gemma 2 · 9B",    note: "Logic"  },
  { id: "llama3:8b",        label: "Llama 3 · 8B",    note: "8K ctx" },
  { id: "phi3:mini",        label: "Phi-3 Mini · 3.8B", note: "128K" },
  { id: "qwen2.5-coder:7b", label: "Qwen 2.5 · 7B",  note: "Code"   },
  { id: "gemma3:12b",       label: "Gemma 3 · 12B",   note: "OOM ⚠" },
];

const MODELS = [
  ...LOCAL_MODELS,
  ...GROQ_MODELS,
  ...OPENAI_MODELS,
  ...GEMINI_MODELS,
  ...OPENROUTER_MODELS,
  ...CEREBRAS_MODELS,
  ...ANTHROPIC_MODELS,
];

export function isGroqModel(id: string) {
  return GROQ_MODELS.some((m) => m.id === id);
}

export function isOpenAIModel(id: string) {
  return OPENAI_MODELS.some((m) => m.id === id);
}

export function isGeminiModel(id: string) {
  return GEMINI_MODELS.some((m) => m.id === id);
}

export function isOpenRouterModel(id: string) {
  return id.includes("/") && !GROQ_MODELS.some((m) => m.id === id) && !CEREBRAS_MODELS.some((m) => m.id === id);
}

export function isCerebrasModel(id: string) {
  return CEREBRAS_MODELS.some((m) => m.id === id);
}

export function isAnthropicModel(id: string) {
  return ANTHROPIC_MODELS.some((m) => m.id === id);
}

const getActiveApiKey = (modelId: string) => {
  if (isGroqModel(modelId)) return localStorage.getItem("chatrag_api_key_groq") || localStorage.getItem("chatrag_api_key") || "";
  if (isOpenAIModel(modelId)) return localStorage.getItem("chatrag_api_key_openai") || "";
  if (isGeminiModel(modelId)) return localStorage.getItem("chatrag_api_key_gemini") || "";
  if (isOpenRouterModel(modelId)) return localStorage.getItem("chatrag_api_key_openrouter") || "";
  if (isCerebrasModel(modelId)) return localStorage.getItem("chatrag_api_key_cerebras") || "";
  if (isAnthropicModel(modelId)) return localStorage.getItem("chatrag_api_key_anthropic") || "";
  return "";
};

const getProviderOfModel = (modelId: string) => {
  if (isGroqModel(modelId)) return "groq";
  if (isOpenAIModel(modelId)) return "openai";
  if (isGeminiModel(modelId)) return "gemini";
  if (isOpenRouterModel(modelId)) return "openrouter";
  if (isCerebrasModel(modelId)) return "cerebras";
  if (isAnthropicModel(modelId)) return "anthropic";
  return "ollama";
};

function fileIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "pdf")  return <FileText size={12} style={{ color: "#f87171", flexShrink: 0 }} />;
  if (ext === "xlsx" || ext === "xls") return <Table2 size={12} style={{ color: "#4ade80", flexShrink: 0 }} />;
  if (ext === "docx" || ext === "doc") return <FileType2 size={12} style={{ color: "#60a5fa", flexShrink: 0 }} />;
  return <FileText size={12} style={{ color: "#a3a3a3", flexShrink: 0 }} />;
}

function ScopePicker({ scope, collections, onChange }: {
  scope: ChatScope;
  collections: Collection[];
  onChange: (s: ChatScope) => void;
}) {
  const [open, setOpen] = useState(false);
  const total = collections.reduce((s, c) => s + c.doc_count, 0);

  const selectedCols = scope.type === "selected" ? scope.collections : [];
  const selectedCount = scope.type === "selected"
    ? selectedCols.reduce((s, n) => s + (collections.find(c => c.name === n)?.doc_count ?? 0), 0)
    : total;

  const label = scope.type === "all"
    ? `All · ${total} files`
    : selectedCols.length === 1
      ? `${selectedCols[0]} · ${selectedCount} files`
      : `${selectedCols.length} folders · ${selectedCount} files`;

  const toggle = (name: string) => {
    const cur = scope.type === "selected" ? scope.collections : [];
    const next = cur.includes(name) ? cur.filter(c => c !== name) : [...cur, name];
    onChange(next.length === 0 ? { type: "all" } : { type: "selected", collections: next });
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest("[data-scope-picker]")) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div className="relative" data-scope-picker="">
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-opacity"
        style={{
          border: `1px solid ${scope.type === "selected" ? "rgba(59,130,246,0.4)" : "rgba(255,255,255,0.1)"}`,
          color: scope.type === "selected" ? "#93c5fd" : "rgba(134,134,139,0.7)",
          background: scope.type === "selected" ? "rgba(59,130,246,0.1)" : "transparent",
        }}
      >
        <FolderOpen size={11} />
        {label}
        <ChevronDown size={10} />
      </button>

      {open && (
        <div
          className="absolute bottom-full mb-2 left-0 rounded-xl overflow-hidden z-50"
          style={{ minWidth: 220, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 -8px 32px rgba(0,0,0,0.5)" }}
          data-scope-picker=""
        >
          <button
            onClick={() => { onChange({ type: "all" }); setOpen(false); }}
            className="w-full flex items-center justify-between px-3 py-2.5 text-[12px] transition-colors"
            style={{
              background: scope.type === "all" ? "rgba(59,130,246,0.12)" : "transparent",
              color: scope.type === "all" ? "#93c5fd" : "#c7c7cc",
              borderBottom: "1px solid rgba(255,255,255,0.06)",
            }}
           
           
          >
            <span className="flex items-center gap-2 font-medium">
              {scope.type === "all" && <span style={{ color: "#93c5fd" }}>✓</span>}
              All files
            </span>
            <span className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{total}</span>
          </button>

          {collections.map(col => {
            const isSelected = scope.type === "selected" && selectedCols.includes(col.name);
            return (
              <button
                key={col.name}
                onClick={() => toggle(col.name)}
                className="w-full flex items-center justify-between px-3 py-2 text-[12px] transition-colors"
                style={{
                  background: isSelected ? "rgba(59,130,246,0.1)" : "transparent",
                  color: isSelected ? "#93c5fd" : "#c7c7cc",
                }}
              >
                <span className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded flex items-center justify-center text-[9px]"
                    style={{ border: `1px solid ${isSelected ? "#93c5fd" : "rgba(255,255,255,0.2)"}`, color: "#93c5fd" }}>
                    {isSelected ? "✓" : ""}
                  </span>
                  <FolderOpen size={11} style={{ opacity: 0.6 }} />
                  {col.name}
                </span>
                <span className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{col.doc_count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ContextBar({
  scope, collections, hybridMode, totalDocs, onScopeChange, onHybridChange, effort, onEffortChange, uiLang,
}: {
  scope: ChatScope;
  collections: Collection[];
  hybridMode: boolean;
  totalDocs: number;
  onScopeChange: (s: ChatScope) => void;
  onHybridChange: (h: boolean) => void;
  effort: "fast" | "balanced" | "reasoning";
  onEffortChange: (e: "fast" | "balanced" | "reasoning") => void;
  uiLang: Lang;
}) {
  const S = UI_STRINGS[uiLang];
  const [open, setOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  // Collections named "Parent/Child" are grouped under a virtual parent here too,
  // matching the sidebar/KB browser, otherwise this dropdown lists them flat and
  // ungrouped next to unrelated top-level folders.
  const groupedCollections = useMemo(() => {
    type Entry =
      | { kind: "flat"; name: string; doc_count: number }
      | { kind: "group"; name: string; totalCount: number; children: { fullName: string; label: string; doc_count: number }[] };
    const flat: Collection[] = [];
    const groups: Record<string, { fullName: string; label: string; doc_count: number }[]> = {};
    for (const col of collections) {
      const slashIdx = col.name.indexOf("/");
      if (slashIdx === -1) {
        flat.push(col);
      } else {
        const parent = col.name.slice(0, slashIdx);
        const label = col.name.slice(slashIdx + 1);
        (groups[parent] ??= []).push({ fullName: col.name, label, doc_count: col.doc_count });
      }
    }
    const entries: Entry[] = flat.map((c) => ({ kind: "flat", name: c.name, doc_count: c.doc_count }));
    for (const [parent, children] of Object.entries(groups)) {
      children.sort((a, b) => a.label.localeCompare(b.label));
      entries.push({ kind: "group", name: parent, totalCount: children.reduce((sum, c) => sum + c.doc_count, 0), children });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    return entries;
  }, [collections]);

  const selectedNames = scope.type === "selected" ? scope.collections : [];
  const label = scope.type === "all"
    ? `${S.allFolders} · ${totalDocs}`
    : selectedNames.length === 1
      ? `${selectedNames[0]} · ${collections.find(c => c.name === selectedNames[0])?.doc_count ?? 0}`
      : S.foldersSelected(selectedNames.length);

  const toggle = (name: string) => {
    const cur = scope.type === "selected" ? scope.collections : [];
    const next = cur.includes(name) ? cur.filter((c) => c !== name) : [...cur, name];
    onScopeChange(next.length === 0 ? { type: "all" } : { type: "selected", collections: next });
  };

  return (
    <div className="flex flex-wrap items-center gap-2 pb-2">
      <div className="relative" ref={ref}>
        <button
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-opacity"
          style={{
            background: scope.type === "all" ? "rgba(255,255,255,0.05)" : "rgba(59,130,246,0.12)",
            border: `1px solid ${scope.type === "all" ? "rgba(255,255,255,0.1)" : "rgba(59,130,246,0.3)"}`,
            color: scope.type === "all" ? "#86868B" : "#93c5fd",
            whiteSpace: "nowrap",
          }}
        >
          {scope.type === "all" ? <Database size={10} /> : <FolderOpen size={10} />}
          {label}
          <ChevronDown size={9} style={{ opacity: 0.6, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
        </button>

        {open && (
          <div className="absolute bottom-full left-0 mb-1.5 rounded-xl overflow-hidden"
            style={{ background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 -8px 32px rgba(0,0,0,0.5)", zIndex: 200, minWidth: 210 }}>
            <div className="p-1">
              <button
                onClick={() => { onScopeChange({ type: "all" }); setOpen(false); }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[11px] text-left transition-colors"
                style={{ background: scope.type === "all" ? "rgba(59,130,246,0.12)" : "transparent", color: scope.type === "all" ? "#93c5fd" : "#c7c7cc" }}
              >
                <Database size={11} style={{ flexShrink: 0 }} />
                <span className="flex-1">{S.allFolders}</span>
                <span style={{ color: "var(--muted-foreground)", fontSize: 10 }}>{totalDocs}</span>
                {scope.type === "all" && <Check size={10} style={{ color: "#93c5fd", flexShrink: 0 }} />}
              </button>
              {collections.length > 0 && (
                <div style={{ height: 1, background: "rgba(255,255,255,0.05)", margin: "2px 8px" }} />
              )}
              {groupedCollections.map((entry) => {
                if (entry.kind === "flat") {
                  const sel = selectedNames.includes(entry.name);
                  return (
                    <button
                      key={entry.name}
                      onClick={() => toggle(entry.name)}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[11px] text-left transition-colors"
                      style={{ background: sel ? "rgba(59,130,246,0.1)" : "transparent", color: sel ? "#93c5fd" : "#c7c7cc" }}
                    >
                      <FolderOpen size={11} style={{ flexShrink: 0 }} />
                      <span className="flex-1 truncate">{entry.name}</span>
                      <span style={{ color: "var(--muted-foreground)", fontSize: 10 }}>{entry.doc_count}</span>
                      {sel && <Check size={10} style={{ color: "#93c5fd", flexShrink: 0 }} />}
                    </button>
                  );
                }
                const isExpanded = expandedGroups.has(entry.name);
                return (
                  <div key={entry.name}>
                    <button
                      onClick={() => setExpandedGroups((prev) => {
                        const next = new Set(prev);
                        next.has(entry.name) ? next.delete(entry.name) : next.add(entry.name);
                        return next;
                      })}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[11px] text-left transition-colors"
                      style={{ color: "#c7c7cc" }}
                    >
                      {isExpanded ? <ChevronDown size={10} style={{ flexShrink: 0 }} /> : <ChevronRight size={10} style={{ flexShrink: 0 }} />}
                      <FolderOpen size={11} style={{ flexShrink: 0 }} />
                      <span className="flex-1 truncate font-semibold">{entry.name}</span>
                      <span style={{ color: "var(--muted-foreground)", fontSize: 10 }}>{entry.totalCount}</span>
                    </button>
                    {isExpanded && entry.children.map((child) => {
                      const sel = selectedNames.includes(child.fullName);
                      return (
                        <button
                          key={child.fullName}
                          onClick={() => toggle(child.fullName)}
                          className="w-full flex items-center gap-2 py-2 rounded-lg text-[11px] text-left transition-colors"
                          style={{ paddingLeft: 26, paddingRight: 12, background: sel ? "rgba(59,130,246,0.1)" : "transparent", color: sel ? "#93c5fd" : "#c7c7cc" }}
                         
                         
                        >
                          <FolderOpen size={11} style={{ flexShrink: 0 }} />
                          <span className="flex-1 truncate">{child.label}</span>
                          <span style={{ color: "var(--muted-foreground)", fontSize: 10 }}>{child.doc_count}</span>
                          {sel && <Check size={10} style={{ color: "#93c5fd", flexShrink: 0 }} />}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <button
        onClick={() => onHybridChange(!hybridMode)}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-opacity duration-200 shrink-0"
        style={{
          background: hybridMode ? "var(--primary)" : "rgba(255,255,255,0.04)",
          border: `1px solid ${hybridMode ? "rgba(59,130,246,0.5)" : "rgba(255,255,255,0.08)"}`,
          color: hybridMode ? "#fff" : "var(--muted-foreground)",
        }}
      >
        {S.hybridLabel}
      </button>

      <div className="flex items-center rounded-lg overflow-hidden shrink-0" style={{ border: "1px solid rgba(255,255,255,0.08)" }}>
        {([
          ["fast", Zap, S.effortFast, S.effortFastTitle],
          ["balanced", Gauge, S.effortBalanced, S.effortBalancedTitle],
          ["reasoning", Brain, S.effortReasoning, S.effortReasoningTitle],
        ] as const).map(([key, Icon, label, title]) => (
          <button
            key={key}
            onClick={() => onEffortChange(key)}
            title={title}
            className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium transition-opacity duration-150"
            style={{
              background: effort === key ? "rgba(59,130,246,0.18)" : "transparent",
              color: effort === key ? "#93c5fd" : "rgba(134,134,139,0.6)",
            }}
           
           
          >
            <Icon size={10} />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function TranslatorPanel({
  apiKeyGemini,
  apiKeyGroq,
  apiKeyOpenRouter,
  apiKeyOpenAI,
  apiKeyCerebras,
  apiKeyAnthropic,
  activeModel,
  serverProviders,
  uiLang,
}: {
  apiKeyGemini: string;
  apiKeyGroq: string;
  apiKeyOpenRouter: string;
  apiKeyOpenAI: string;
  apiKeyCerebras: string;
  apiKeyAnthropic: string;
  activeModel: string;
  serverProviders: Record<string, boolean>;
  uiLang: Lang;
}) {
  const S = UI_STRINGS[uiLang];
  const [jpInput, setJpInput] = useState("");
  const [vnOutput, setVnOutput] = useState("");
  const [txStatus, setTxStatus] = useState<"idle" | "loading" | "streaming" | "done" | "error">("idle");
  const [txError, setTxError] = useState("");
  const [txCopied, setTxCopied] = useState(false);
  const txAbortRef = useRef(false);

  const getTranslateProvider = (): { key: string; provider: string; model: string } => {
    const provider = getProviderOfModel(activeModel);
    if (isGeminiModel(activeModel) && apiKeyGemini) return { key: apiKeyGemini, provider, model: activeModel };
    if (isGroqModel(activeModel) && apiKeyGroq) return { key: apiKeyGroq, provider, model: activeModel };
    if (isOpenRouterModel(activeModel) && apiKeyOpenRouter) return { key: apiKeyOpenRouter, provider, model: activeModel };
    if (isCerebrasModel(activeModel) && apiKeyCerebras) return { key: apiKeyCerebras, provider, model: activeModel };
    if (isOpenAIModel(activeModel) && apiKeyOpenAI) return { key: apiKeyOpenAI, provider, model: activeModel };
    if (isAnthropicModel(activeModel) && apiKeyAnthropic) return { key: apiKeyAnthropic, provider, model: activeModel };
    return { key: "", provider, model: activeModel };
  };

  const handleTranslate = async () => {
    if (!jpInput.trim() || txStatus === "loading" || txStatus === "streaming") return;
    const prov = getTranslateProvider();
    if (!prov.key && !serverProviders[prov.provider]) {
      setTxError(S.txNoApiKey(prov.provider));
      setTxStatus("error");
      return;
    }
    txAbortRef.current = false;
    setVnOutput("");
    setTxError("");
    setTxStatus("loading");
    await new Promise((r) => setTimeout(r, 180));
    if (txAbortRef.current) return;
    setTxStatus("streaming");
    translateStreamDirect(
      jpInput,
      prov.key,
      prov.provider,
      (chunk) => { if (!txAbortRef.current) setVnOutput((p) => p + chunk); },
      () => { if (!txAbortRef.current) setTxStatus("done"); },
      (msg) => { setTxError(msg); setTxStatus("error"); },
      prov.model
    );
  };

  const handleAbort = () => {
    txAbortRef.current = true;
    setTxStatus("idle");
  };

  const handleReset = () => {
    txAbortRef.current = true;
    setJpInput("");
    setVnOutput("");
    setTxStatus("idle");
    setTxError("");
  };

  const isLoading = txStatus === "loading";
  const isStreaming = txStatus === "streaming";
  const prov = getTranslateProvider();
  const txProgress = txStatus === "done" ? 100
    : txStatus === "streaming" ? Math.min(95, Math.round((vnOutput.length / Math.max(1, jpInput.length * 1.7)) * 100))
    : txStatus === "loading" ? 5
    : 0;

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
      {/* Translator header bar */}
      <div
        className="shrink-0 flex items-center justify-between px-6 py-2.5"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <div className="flex items-center gap-3">
          <span className="text-[13px] font-semibold" style={{ color: "#F5F5F7" }}>{S.translatorTitle}</span>
          <span
            className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
            style={{ background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.25)", color: "#fca5a5" }}
          >
            {S.translatorPair}
          </span>
          {(prov.key || serverProviders[prov.provider]) && (
            <span
              className="px-2 py-0.5 rounded-full text-[10px]"
              style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", color: "#86868B" }}
            >
              {S.txViaProvider(prov.provider, !prov.key && !!serverProviders[prov.provider])}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {isStreaming && (
            <button
              onClick={handleAbort}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium"
              style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171" }}
            >
              <Square size={10} fill="#f87171" />
              {S.stopBtn}
            </button>
          )}
          {(jpInput || vnOutput) && !isStreaming && (
            <button
              onClick={handleReset}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] transition-opacity"
              style={{ border: "1px solid rgba(255,255,255,0.1)", color: "#86868B" }}
             
             
            >
              <RefreshCw size={11} />
              {S.txResetBtn}
            </button>
          )}
        </div>
      </div>

      {/* 2-panel layout */}
      <div className="flex-1 flex min-h-0">
        {/* Left panel, JP input */}
        <div
          className="flex-1 flex flex-col min-w-0"
          style={{ borderRight: "1px solid rgba(255,255,255,0.06)" }}
        >
          <div
            className="shrink-0 flex items-center justify-between px-4 py-2"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
          >
            <span className="text-[11px] font-semibold tracking-wider uppercase" style={{ color: "#86868B" }}>
              {S.txJapaneseLabel}
            </span>
            {jpInput && (
              <div className="flex items-center gap-2">
                <span className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>
                  {S.txCharCount(jpInput.length)}
                </span>
                <button
                  onClick={() => setJpInput("")}
                  className="ui-icon-btn w-6 h-6"
                  aria-label={S.clearJpInput}
                  title={S.clearJpInput}
                  style={{ color: "var(--muted-foreground)" }}
                 
                 
                >
                  <X size={12} />
                </button>
              </div>
            )}
          </div>

          <textarea
            value={jpInput}
            onChange={(e) => setJpInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); handleTranslate(); } }}
            placeholder={`${S.jpPastePlaceholder}\n\n${S.txCtrlEnterHint}`}
            className="flex-1 bg-transparent resize-none outline-none p-4 text-sm leading-relaxed scrollbar-hide"
            style={{
              color: "#F5F5F7",
              caretColor: "#3B82F6",
              fontFamily: "inherit",
              minHeight: 0,
            }}
            spellCheck={false}
          />

          <div
            className="shrink-0 flex items-center justify-end px-4 py-2.5 gap-2"
            style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}
          >
            <button
              onClick={handleTranslate}
              disabled={!jpInput.trim() || isLoading || isStreaming}
              className="flex items-center gap-2 px-5 py-1.5 rounded-full text-[12px] font-semibold transition-opacity duration-200"
              style={{
                background: jpInput.trim() && !isLoading && !isStreaming
                  ? "var(--primary)"
                  : "rgba(255,255,255,0.06)",
                color: jpInput.trim() && !isLoading && !isStreaming ? "#fff" : "rgba(134,134,139,0.4)",
                cursor: !jpInput.trim() || isLoading || isStreaming ? "not-allowed" : "pointer",
              }}
            >
              {isLoading || isStreaming ? (
                <><Loader size={11} className="animate-spin" />{S.txTranslating}</>
              ) : (
                S.txTranslateBtn
              )}
            </button>
          </div>
        </div>

        {/* Right panel, VN output */}
        <div className="flex-1 flex flex-col min-w-0">
          <div
            className="shrink-0 flex items-center justify-between px-4 py-2"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
          >
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider uppercase" style={{ color: "#86868B" }}>
                {S.txVietnameseLabel}
              </span>
              {txStatus === "streaming" && (
                <span className="text-[10px]" style={{ color: "#3B82F6" }}>{S.txProgressLabel(txProgress)}</span>
              )}
              {txStatus === "done" && (
                <span className="text-[10px]" style={{ color: "#10b981" }}>{S.txDoneLabel}</span>
              )}
              {txStatus === "error" && (
                <span className="text-[10px]" style={{ color: "#f87171" }}>{S.txErrorLabel}</span>
              )}
            </div>
            {vnOutput && !isStreaming && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(vnOutput);
                  setTxCopied(true);
                  setTimeout(() => setTxCopied(false), 1500);
                }}
                className="flex items-center gap-1 text-[10px] transition-opacity"
                style={{ color: txCopied ? "#10b981" : "#86868B" }}
              >
                {txCopied ? <Check size={11} /> : <Copy size={11} />}
                {txCopied ? S.copiedBtn : S.copyBtn}
              </button>
            )}
          </div>

          {(isLoading || isStreaming || txStatus === "done") && (
            <div className="shrink-0 h-[2px] w-full" style={{ background: "rgba(255,255,255,0.05)" }}>
              <div
                className="h-[2px] transition-opacity duration-300"
                style={{
                  width: `${txProgress}%`,
                  background: txStatus === "done"
                    ? "#10b981"
                    : "var(--primary)",
                }}
              />
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-4 py-4 scrollbar-hide">
            {txStatus === "error" ? (
              <div
                className="text-[13px] p-3 rounded-xl leading-relaxed"
                style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)", color: "#f87171" }}
              >
                ⚠ {txError}
              </div>
            ) : isLoading ? (
              <div className="flex flex-col gap-3 pt-1">
                {[75, 60, 70, 50, 65].map((w, i) => (
                  <div
                    key={i}
                    className="h-3.5 rounded-md animate-pulse"
                    style={{ width: `${w}%`, background: "rgba(255,255,255,0.05)" }}
                  />
                ))}
              </div>
            ) : vnOutput ? (
              <div
                className="selectable-text text-[14px] leading-[1.9] whitespace-pre-wrap break-words"
                style={{ color: "#d1d1d6", fontFamily: "inherit" }}
              >
                {vnOutput}
                {isStreaming && (
                  <span
                    className="inline-block w-[2px] h-[1em] ml-0.5 align-middle animate-pulse"
                    style={{ background: "#3B82F6", verticalAlign: "middle" }}
                  />
                )}
                {txStatus === "done" && countResidualCJK(vnOutput) > 0 && (
                  <div
                    className="mt-4 flex items-start gap-2 px-3 py-2 rounded-lg text-[12px]"
                    style={{ background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)", color: "#fcd34d" }}
                  >
                    <AlertCircle size={13} className="mt-0.5 shrink-0" />
                    <span>
                      {S.txResidualWarning(countResidualCJK(vnOutput))}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div
                className="h-full flex flex-col items-center justify-center gap-2"
                style={{ color: "var(--muted-foreground)" }}
              >
                <span style={{ fontSize: 36, fontFamily: "serif" }}>翻</span>
                <span className="text-[12px]">{S.txEmptyPlaceholder}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

type AuthUser = { id: string; email: string; role: string; created_at: number; department?: string | null; is_department_head?: boolean; expires_at?: number | null; must_change_password?: boolean };

const IMAGE_PREVIEW_MEMORY: Record<string, string> = {};
const IMAGE_DRAFT_MEMORY: Record<string, ChatImageDraft> = {};

function rememberImagePreviews(images: ChatImageDraft[]) {
  for (const img of images) {
    IMAGE_PREVIEW_MEMORY[img.id] = img.previewUrl;
    IMAGE_DRAFT_MEMORY[img.id] = img;
  }
}

function draftsFromMarkers(markers: ChatImageMarker[] | undefined): ChatImageDraft[] {
  if (!markers?.length) return [];
  return markers.map((marker) => IMAGE_DRAFT_MEMORY[marker.id]).filter((img): img is ChatImageDraft => !!img);
}

const IMAGE_ERROR_LABELS = (S: typeof UI_STRINGS.vi): Record<ImageErrorCode, string> => ({
  image_invalid: S.imageInvalid,
  image_type_not_allowed: S.imageTypeNotAllowed,
  image_too_large: S.imageTooLarge,
  image_too_many: S.imageTooMany,
  image_model_cannot_see: S.imageModelCannotSee,
  image_webp_not_supported: S.imageWebpNotSupported,
});

// value must match the KB collection folder name exactly (e.g. "AanJSC_Documents/Engineering")
//, the department-head approval system compares user.department against that folder name
// directly, so a display-only Vietnamese label here would silently break authority matching.
const DEPARTMENT_OPTIONS: { value: string; label: string }[] = [
  { value: "Ban Giám đốc", label: "Ban Giám đốc" },
  { value: "Finance", label: "Phòng Kế toán" },
  { value: "Engineering", label: "Phòng Kỹ thuật" },
  { value: "HR", label: "Phòng Nhân sự" },
  { value: "Sales", label: "Phòng Kinh doanh" },
  { value: "Marketing", label: "Phòng Marketing" },
  { value: "IT", label: "Phòng Công nghệ thông tin" },
];

function departmentLabel(value?: string | null): string {
  return DEPARTMENT_OPTIONS.find((d) => d.value === value)?.label || value || "";
}

function LoginScreen({ uiLang, onSetUiLang, onLogin }: { uiLang: Lang; onSetUiLang: (lang: Lang) => void; onLogin: (token: string, user: AuthUser) => void }) {
  const S = UI_STRINGS[uiLang];
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorKey, setErrorKey] = useState("");
  const [errorDetail, setErrorDetail] = useState("");
  const [resetMode, setResetMode] = useState(false);
  const [resetCode, setResetCode] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [resetNotice, setResetNotice] = useState(false);
  const error = errorKey ? String((S as Record<string, unknown>)[errorKey] || errorDetail) : errorDetail;
  const setError = (key: string, detail = "") => { setErrorKey(key); setErrorDetail(detail); };
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!langMenuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (langMenuRef.current?.contains(e.target as Node)) return;
      setLangMenuOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [langMenuOpen]);

  const LANG_OPTIONS: [Lang, string][] = [["vi", "Tiếng Việt"], ["en", "English"], ["zh", "中文"], ["ja", "日本語"]];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password || loading) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) setError("loginWrongCredentials");
        else if (typeof data?.detail === "string") setError("", data.detail);
        else setError("loginGenericError");
        setLoading(false);
        return;
      }
      onLogin(data.access_token, data.user);
    } catch {
      setError("loginGenericError");
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !resetCode.trim() || !resetPassword || loading) return;
    if (resetPassword.length < 8) {
      setError("changePasswordTooShort");
      return;
    }
    if (resetPassword !== resetConfirm) {
      setError("changePasswordMismatch");
      return;
    }
    setLoading(true);
    setError("");
    setResetNotice(false);
    try {
      const res = await fetch("/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), code: resetCode.trim(), new_password: resetPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429) setError("resetTooMany");
        else if (res.status === 401) setError("resetInvalid");
        else if (typeof data?.detail === "string") setError("", data.detail);
        else setError("resetFailed");
        setLoading(false);
        return;
      }
      setResetMode(false);
      setResetCode("");
      setResetPassword("");
      setResetConfirm("");
      setPassword("");
      setResetNotice(true);
      setLoading(false);
    } catch {
      setError("resetFailed");
      setLoading(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    background: "#19191c",
    border: "1px solid rgba(255,255,255,0.08)",
    color: "#F5F5F7",
    transition: "border-color 0.2s ease, background 0.2s ease",
  };
  const focusInput = (e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.borderColor = "rgba(148,163,255,0.5)";
    e.currentTarget.style.background = "#1e1e22";
  };
  const blurInput = (e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.borderColor = "rgba(255,255,255,0.08)";
    e.currentTarget.style.background = "#19191c";
  };
  const canSubmit = !!email.trim() && !!password && !loading;
  const canReset = !!email.trim() && !!resetCode.trim() && !!resetPassword && !!resetConfirm && !loading;

  return (
    <div className="w-screen h-screen flex items-center justify-center relative overflow-hidden" style={{ background: "var(--background)" }}>
      <form
        onSubmit={resetMode ? handleReset : handleSubmit}
        className="w-full flex flex-col gap-5 p-8 relative"
        style={{
          maxWidth: 380,
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-card)",
        }}
      >
        <div className="absolute top-4 right-4" ref={langMenuRef}>
          <button
            type="button"
            onClick={() => setLangMenuOpen((o) => !o)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] transition-colors"
            style={{ color: "rgba(134,134,139,0.8)", background: "rgba(255,255,255,0.04)" }}
           
           
          >
            <Globe size={12} />
            {uiLang.toUpperCase()}
          </button>
          {langMenuOpen && (
            <div
              className="absolute right-0 top-full mt-1.5 rounded-xl overflow-hidden z-10"
              style={{ width: 140, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
            >
              {LANG_OPTIONS.map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => { onSetUiLang(code); setLangMenuOpen(false); }}
                  className="ui-menu-item w-full flex items-center justify-between px-3 py-2 text-[11px] text-left"
                  style={{ color: uiLang === code ? "#f5f5f7" : "#86868B" }}
                 
                 
                >
                  <span>{label}</span>
                  {uiLang === code && <Check size={11} style={{ color: "#c7c7cc" }} />}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col items-center gap-2 mb-1">
          <h1 className="text-[21px] font-semibold tracking-tight" style={{ color: "#F5F5F7" }}>{resetMode ? S.resetTitle : S.loginTitle}</h1>
          <p className="text-[12.5px] text-center" style={{ color: "var(--muted-foreground)" }}>{resetMode ? S.resetSubtitle : S.loginSubtitle}</p>
        </div>

        <div className="flex flex-col gap-3">
          <input
            type="email"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onFocus={focusInput}
            onBlur={blurInput}
            placeholder={S.loginEmailPlaceholder}
            className="login-input w-full text-[13.5px] rounded-2xl px-4 py-3 outline-none"
            style={inputStyle}
          />
          {resetMode ? (
            <>
              <input
                type="text"
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                onFocus={focusInput}
                onBlur={blurInput}
                placeholder={S.resetCodePlaceholder}
                className="login-input w-full text-[13.5px] rounded-2xl px-4 py-3 outline-none"
                style={inputStyle}
                autoComplete="one-time-code"
              />
              <input
                type={showPassword ? "text" : "password"}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                onFocus={focusInput}
                onBlur={blurInput}
                placeholder={S.resetNewPasswordPlaceholder}
                className="login-input w-full text-[13.5px] rounded-2xl px-4 py-3 outline-none"
                style={inputStyle}
                autoComplete="new-password"
              />
              <input
                type={showPassword ? "text" : "password"}
                value={resetConfirm}
                onChange={(e) => setResetConfirm(e.target.value)}
                onFocus={focusInput}
                onBlur={blurInput}
                placeholder={S.resetConfirmPlaceholder}
                className="login-input w-full text-[13.5px] rounded-2xl px-4 py-3 outline-none"
                style={inputStyle}
                autoComplete="new-password"
              />
            </>
          ) : (
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onFocus={focusInput}
              onBlur={blurInput}
              placeholder={S.loginPasswordPlaceholder}
              className="login-input w-full text-[13.5px] rounded-2xl px-4 py-3 pr-10 outline-none"
              style={inputStyle}
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              className="ui-icon-btn absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7"
              aria-label={showPassword ? S.hidePassword : S.showPassword}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          )}
        </div>

        {resetNotice && (
          <p className="text-[12px] px-1 -mt-1" style={{ color: "#86efac" }}>{S.resetSuccess}</p>
        )}
        {error && (
          <p className="text-[12px] px-1 -mt-1" style={{ color: "#f87171" }}>{error}</p>
        )}

        <button
          type="submit"
          disabled={resetMode ? !canReset : !canSubmit}
          className="btn-accent w-full py-3 text-[13.5px] font-semibold"
          style={{
            cursor: (resetMode ? canReset : canSubmit) ? "pointer" : "not-allowed",
          }}
        >
          {loading ? (resetMode ? S.resetLoading : S.loginLoading) : (resetMode ? S.resetBtn : S.loginBtn)}
        </button>
        <button
          type="button"
          className="ui-text-hover text-[12px] self-center"
          onClick={() => { setResetMode((v) => !v); setError(""); setResetNotice(false); }}
        >
          {resetMode ? S.backToLogin : S.forgotPassword}
        </button>
      </form>

      <style>{`
        .login-input:-webkit-autofill,
        .login-input:-webkit-autofill:hover,
        .login-input:-webkit-autofill:focus {
          -webkit-box-shadow: 0 0 0px 1000px #19191c inset;
          -webkit-text-fill-color: #F5F5F7;
          caret-color: #F5F5F7;
          transition: background-color 9999s ease-in-out 0s;
        }
      `}</style>
    </div>
  );
}

// ── Main App ───────────────────────────────────────────────────────────────

export default function App() {
  const [authToken, setAuthToken] = useState<string | null>(() => localStorage.getItem(AUTH_TOKEN_KEY));
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => {
    try { return JSON.parse(localStorage.getItem(AUTH_USER_KEY) || "null"); } catch { return null; }
  });
  const [authUiLang, setAuthUiLang] = useState<Lang>(() => (localStorage.getItem("ui_lang") as Lang) || "vi");
  const handleSetAuthUiLang = (lang: Lang) => {
    localStorage.setItem("ui_lang", lang);
    setAuthUiLang(lang);
  };

  useEffect(() => {
    const onExpired = () => { setAuthToken(null); setCurrentUser(null); };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  useEffect(() => {
    if (!authToken) return;
    let cancelled = false;
    fetch("/auth/me")
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401) {
          setAuthToken(null);
          setCurrentUser(null);
          return;
        }
        if (!res.ok) return;
        const user = await res.json();
        const next: AuthUser = {
          id: user.id,
          email: user.email,
          role: user.role,
          created_at: user.created_at,
          department: user.department,
          is_department_head: user.is_department_head,
          expires_at: user.expires_at,
          must_change_password: !!user.must_change_password,
        };
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(next));
        setCurrentUser(next);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [authToken]);

  const handleLogin = (token: string, user: AuthUser) => {
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    setAuthToken(token);
    setCurrentUser(user);
  };

  const handleLogout = () => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (token) {
      fetch("/auth/logout", { method: "POST" }).catch(() => {});
    }
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
    setAuthToken(null);
    setCurrentUser(null);
  };

  const handlePasswordChanged = (token: string, user: Record<string, unknown>) => {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
      setAuthToken(token);
    }
    const next: AuthUser = {
      id: String(user.id || currentUser?.id || ""),
      email: String(user.email || currentUser?.email || ""),
      role: String(user.role || currentUser?.role || "user"),
      created_at: Number(user.created_at || currentUser?.created_at || 0),
      department: (user.department as string | null | undefined) ?? currentUser?.department,
      is_department_head: Boolean(user.is_department_head ?? currentUser?.is_department_head),
      expires_at: (user.expires_at as number | null | undefined) ?? currentUser?.expires_at,
      must_change_password: false,
    };
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(next));
    setCurrentUser(next);
  };

  if (!authToken) {
    return <LoginScreen uiLang={authUiLang} onSetUiLang={handleSetAuthUiLang} onLogin={handleLogin} />;
  }

  if (currentUser?.must_change_password) {
    const S = UI_STRINGS[authUiLang];
    return (
      <ChangePasswordScreen
        labels={S}
        forced
        onChanged={handlePasswordChanged}
        onCancel={handleLogout}
      />
    );
  }

  // Keying on the user id forces a full remount on every login/logout, otherwise
  // React reuses the same AuthedApp instance across accounts in the same tab and
  // in-memory state (chats, KB filters, etc.) from the previous user leaks through
  // until a hard page reload happens to wipe it.
  return <AuthedApp key={currentUser?.id ?? "anon"} currentUser={currentUser} onLogout={handleLogout} onPasswordChanged={handlePasswordChanged} />;
}

function AuthedApp({ currentUser, onLogout, onPasswordChanged }: { currentUser: AuthUser | null; onLogout: () => void; onPasswordChanged: (token: string, user: Record<string, unknown>) => void }) {
  // Renaming a shared KB folder is restricted to admins and Ban Giám đốc, everyone
  // else needs to go through the (not yet built) approval workflow instead of
  // renaming freely.
  const canRenameFolders = currentUser?.role === "admin" || currentUser?.department === "Ban Giám đốc";
  // Mirrors has_write_authority in the backend's permissions.py, which decides in the end:
  // admins and Ban Giám đốc can add/delete anywhere, a department head only in their own
  // department's folder and its subfolders. Everyone else has to file a request instead.
  const canActOnCollection = (collection: string) => {
    if (currentUser?.role === "admin" || currentUser?.department === "Ban Giám đốc") return true;
    const departments = DEPARTMENT_OPTIONS.map((d) => d.value.toLowerCase());
    const owner = collection.toLowerCase().split("/").map((part) => part.trim()).reverse().find((part) => departments.includes(part));
    return !!currentUser?.is_department_head && !!owner && currentUser?.department?.toLowerCase() === owner;
  };
  const [chats, setChats] = useState<Chat[]>(() => loadChatsFromStorage(currentUser?.id));
  const [chatsSynced, setChatsSynced] = useState(false);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [mode, setMode] = useState<"chat" | "translate">("chat");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const getProviderKeyInfo = (provider: string) => {
    switch (provider) {
      case "groq":
        return {
          key: apiKeyGroq,
          setKey: setApiKeyGroq,
          localKey: "chatrag_api_key_groq",
          label: "Groq",
          placeholder: "gsk_...",
          models: GROQ_MODELS,
          link: "console.groq.com",
        };
      case "openai":
        return {
          key: apiKeyOpenAI,
          setKey: setApiKeyOpenAI,
          localKey: "chatrag_api_key_openai",
          label: "OpenAI",
          placeholder: "sk-...",
          models: OPENAI_MODELS,
          link: "platform.openai.com",
        };
      case "gemini":
        return {
          key: apiKeyGemini,
          setKey: setApiKeyGemini,
          localKey: "chatrag_api_key_gemini",
          label: "Gemini",
          placeholder: "AIzaSy...",
          models: GEMINI_MODELS,
          link: "aistudio.google.com",
        };
      case "openrouter":
        return {
          key: apiKeyOpenRouter,
          setKey: setApiKeyOpenRouter,
          localKey: "chatrag_api_key_openrouter",
          label: "OpenRouter",
          placeholder: "sk-or-...",
          models: OPENROUTER_MODELS,
          link: "openrouter.ai/keys",
        };
      case "cerebras":
        return {
          key: apiKeyCerebras,
          setKey: setApiKeyCerebras,
          localKey: "chatrag_api_key_cerebras",
          label: "Cerebras",
          placeholder: "csk-...",
          models: CEREBRAS_MODELS,
          link: "cloud.cerebras.ai",
        };
      case "anthropic":
        return {
          key: apiKeyAnthropic,
          setKey: setApiKeyAnthropic,
          localKey: "chatrag_api_key_anthropic",
          label: "Anthropic",
          placeholder: "sk-ant-...",
          models: ANTHROPIC_MODELS,
          link: "console.anthropic.com",
        };
      default:
        return null;
    }
  };

  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<ChatImageDraft[]>([]);
  const [composerDragOver, setComposerDragOver] = useState(false);
  const [visionCapability, setVisionCapability] = useState<VisionCapability | null>(null);
  const [visionWarning, setVisionWarning] = useState("");
  const [imageError, setImageError] = useState("");
  const chatImageInputRef = useRef<HTMLInputElement>(null);
  const pendingImagesRef = useRef<ChatImageDraft[]>([]);
  pendingImagesRef.current = pendingImages;
  const [inputFocused, setInputFocused] = useState(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [browsePreview, setBrowsePreview] = useState<{ url: string; domain: string } | null>(null);
  const [isBrowsing, setIsBrowsing] = useState(false);
  const [webSearchMode, setWebSearchMode] = useState(false);
  const [isWebSearching, setIsWebSearching] = useState(false);
  const webSearchResultsRef = useRef<WebSource[]>([]);
  const isWebSearchActiveRef = useRef(false);
  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;
  const [activeSource, setActiveSource] = useState<Source | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const streamingChatIdRef = useRef<string | null>(null);
  const activeChatIdRef = useRef<string | null>(null);
  const chatsRef = useRef<Chat[]>(chats);
  const [processingStep, setProcessingStep] = useState("embedding");
  const [processingLabel, setProcessingLabel] = useState("");
  const [readingSources, setReadingSources] = useState<string[]>([]);

  const getContextualLabel = (step: string, question: string): string => {
    const q = question.length > 36 ? question.slice(0, 36) + "…" : question;
    const map: Record<string, string> = {
      "web-search": S.stepWebSearch(q),
      embedding: S.stepEmbedding(q),
      searching: S.stepSearching(q),
      filtering: S.stepFiltering,
      generating: S.stepGenerating,
    };
    return map[step] ?? step;
  };
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [uploadJobs, setUploadJobs] = useState<UploadJob[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [kbDocs, setKbDocs] = useState<KBDocument[]>([]);
  const [kbOpen, setKbOpen] = useState(false);
  const [kbLoading, setKbLoading] = useState(false);
  const [kbFilter, setKbFilter] = useState<string | null>(null);
  const [pendingFolders, setPendingFolders] = useState<string[]>([]);
  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [chatScope, setChatScope] = useState<ChatScope>({ type: "all" });
  const [collections, setCollections] = useState<Collection[]>([]);
  const [hybridMode, setHybridMode] = useState(() => localStorage.getItem("chatrag_hybrid") === "true");
  const [effortMode, setEffortMode] = useState<"fast" | "balanced" | "reasoning">(() => {
    const stored = localStorage.getItem("chatrag_effort");
    return stored === "fast" || stored === "reasoning" ? stored : "balanced";
  });
  const [activeModel, setActiveModel] = useState(() => {
    const stored = localStorage.getItem("chatrag_model") || "gemma3:4b";
    const migrated = MODEL_MIGRATIONS[stored];
    if (migrated) {
      localStorage.setItem("chatrag_model", migrated);
      return migrated;
    }
    return stored;
  });
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [promptTemplates, setPromptTemplates] = useState<PromptTemplate[]>(loadPromptTemplates);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [addingTemplate, setAddingTemplate] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplatePrompt, setNewTemplatePrompt] = useState("");
  const [templateSearch, setTemplateSearch] = useState("");
  const templateMenuRef = useRef<HTMLDivElement>(null);
  const [deletingChatId, setDeletingChatId] = useState<string | null>(null);
  // Bulk multi-select delete for chat history, separate from the single-chat
  // delete above so that flow stays untouched.
  const [chatSelectMode, setChatSelectMode] = useState(false);
  const [selectedChatIds, setSelectedChatIds] = useState<Set<string>>(new Set());
  const [bulkDeletingChats, setBulkDeletingChats] = useState(false);
  const [clearDataConfirmOpen, setClearDataConfirmOpen] = useState(false);
  const [clearDataPassword, setClearDataPassword] = useState("");
  const [clearDataError, setClearDataError] = useState("");
  const [clearDataVerifying, setClearDataVerifying] = useState(false);
  // Destructive KB actions (delete folder/group/document) require re-entering the
  // admin password, same idea as clearData above, but generic over any delete action.
  const [kbDeleteAction, setKbDeleteAction] = useState<(() => void | Promise<void>) | null>(null);
  const [kbDeletePassword, setKbDeletePassword] = useState("");
  const [kbDeleteError, setKbDeleteError] = useState("");
  const [kbDeleteVerifying, setKbDeleteVerifying] = useState(false);
  // Multi-select for bulk-deleting several KB collections at once (admin only,
  // inside the Knowledge Base browser modal).
  const [selectedKbFolders, setSelectedKbFolders] = useState<Set<string>>(new Set());
  // Rename-approval workflow: non-privileged users submit a request instead of
  // renaming directly; admins/Ban Giám đốc review and approve or reject it.
  const [renameRequestTarget, setRenameRequestTarget] = useState<{ name: string; displayName: string } | null>(null);
  const [renameRequestNewName, setRenameRequestNewName] = useState("");
  const [renameRequestSubmitting, setRenameRequestSubmitting] = useState(false);
  const [renameRequestsOpen, setRenameRequestsOpen] = useState(false);
  const [renameRequests, setRenameRequests] = useState<KbRequest[]>([]);
  const [renameRequestsLoading, setRenameRequestsLoading] = useState(false);
  const [rejectingRequestId, setRejectingRequestId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  // Approving a "delete entire folder" request is far more destructive than any
  // other request type here, it wipes every document in that folder at once,
  // with no undo if the source files aren't preserved elsewhere. Everything else
  // (rename, single-document delete, add-confirmation) approves in one click.
  const [confirmingApproveId, setConfirmingApproveId] = useState<string | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditSummary, setAuditSummary] = useState<{
    total_queries: number; avg_latency_ms: number; error_count: number;
    by_model: Record<string, { count: number; avg_latency_ms: number; errors: number }>;
    by_user: Record<string, number>;
  } | null>(null);
  const [auditRows, setAuditRows] = useState<{
    ts: number; user_email: string | null; question: string | null; model: string;
    collections: string[]; document_ids: string[]; latency_ms: number; success: boolean;
  }[]>([]);
  const [auditFilterUser, setAuditFilterUser] = useState("");
  const loadAudit = useCallback(async (filterUser?: string) => {
    setAuditLoading(true);
    try {
      const [summaryRes, auditRes] = await Promise.all([
        fetch("/metrics/summary"),
        fetch(`/metrics/audit${filterUser ? `?user_email=${encodeURIComponent(filterUser)}` : ""}`),
      ]);
      if (summaryRes.ok) setAuditSummary(await summaryRes.json());
      if (auditRes.ok) setAuditRows((await auditRes.json()).rows);
    } finally {
      setAuditLoading(false);
    }
  }, []);
  const [userMgmtOpen, setUserMgmtOpen] = useState(false);
  const [userList, setUserList] = useState<AuthUser[]>([]);
  const [userListLoading, setUserListLoading] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<"user" | "admin">("user");
  const [newUserDepartment, setNewUserDepartment] = useState("");
  const [newUserIsDeptHead, setNewUserIsDeptHead] = useState(false);
  const [newUserExpiry, setNewUserExpiry] = useState("");
  const [userMgmtError, setUserMgmtError] = useState("");
  const [creatingUser, setCreatingUser] = useState(false);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);

  const refreshUserList = useCallback(async () => {
    setUserListLoading(true);
    try {
      const res = await fetch("/auth/users");
      if (res.ok) setUserList(await res.json());
    } finally {
      setUserListLoading(false);
    }
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserEmail.trim() || !newUserPassword || creatingUser) return;
    setCreatingUser(true);
    setUserMgmtError("");
    try {
      const res = await fetch("/auth/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newUserEmail.trim(), password: newUserPassword, role: newUserRole, department: newUserDepartment || null,
          is_department_head: newUserRole === "user" && !!newUserDepartment && newUserIsDeptHead,
          expires_at: newUserExpiry ? Math.floor(new Date(newUserExpiry + "T23:59:59").getTime() / 1000) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUserMgmtError(data?.detail || S.userMgmtGenericError);
        return;
      }
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserRole("user");
      setNewUserDepartment("");
      setNewUserIsDeptHead(false);
      setNewUserExpiry("");
      refreshUserList();
    } catch {
      setUserMgmtError(S.userMgmtGenericError);
    } finally {
      setCreatingUser(false);
    }
  };

  const handleDeleteUser = async (id: string) => {
    await fetch(`/auth/users/${id}`, { method: "DELETE" });
    setDeletingUserId(null);
    refreshUserList();
  };

  const handleUpdateUserDepartment = async (id: string, department: string) => {
    await fetch(`/auth/users/${id}/department`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ department: department || null }),
    });
    refreshUserList();
  };

  const handleToggleDeptHead = async (id: string, isDepartmentHead: boolean) => {
    await fetch(`/auth/users/${id}/department-head`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_department_head: isDepartmentHead }),
    });
    refreshUserList();
  };

  const handleUpdateUserExpiry = async (id: string, dateStr: string) => {
    const expires_at = dateStr ? Math.floor(new Date(dateStr + "T23:59:59").getTime() / 1000) : null;
    await fetch(`/auth/users/${id}/expiry`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expires_at }),
    });
    refreshUserList();
  };
  const [uiLang, setUiLang] = useState<Lang>(() => (localStorage.getItem("ui_lang") as Lang) || "vi");
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const S = UI_STRINGS[uiLang];
  const SENSITIVITY_BADGE: Record<string, { label: string; color: string; bg: string }> = {
    public: { label: S.sensitivityPublic, color: "#86efac", bg: "rgba(34,197,94,0.12)" },
    confidential: { label: S.sensitivityConfidential, color: "#fcd34d", bg: "rgba(245,158,11,0.15)" },
    secret: { label: S.sensitivitySecret, color: "#f87171", bg: "rgba(239,68,68,0.15)" },
  };
  const updateDocSensitivity = async (documentId: string, value: string) => {
    const r = await fetch(`/ingest/documents/${documentId}/sensitivity`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sensitivity: value }),
    });
    if (r.ok) loadKbDocs(); else addToast(S.sensitivityUpdateFailed, "error");
  };
  const handleSetLang = (lang: Lang) => { localStorage.setItem("ui_lang", lang); setUiLang(lang); };
  useEffect(() => {
    // Re-derive default template names when the UI language changes (or on first
    // mount, to self-heal a language cached from before this per-language default
    // existed), but only if the user never actually customized the defaults
    // (added/removed any), so real user edits are never overwritten.
    const defaultIds = new Set(["d1", "d2", "d3", "d4", "d5"]);
    const currentIds = promptTemplates.map((t) => t.id);
    // A pinned template is real user customization even though its id is still
    // one of the defaults, without this check, pinning one and later touching
    // this effect again (e.g. a page reload) would silently wipe the pin, since
    // the id-set check alone can't tell "untouched" apart from "same 5 ids, but
    // the user changed something about them."
    const isUntouchedDefaults = currentIds.length === defaultIds.size
      && currentIds.every((id) => defaultIds.has(id))
      && !promptTemplates.some((t) => t.pinned);
    if (isUntouchedDefaults) {
      const fresh = DEFAULT_PROMPT_TEMPLATES[uiLang] || DEFAULT_PROMPT_TEMPLATES.vi;
      setPromptTemplates(fresh);
      savePromptTemplates(fresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uiLang]);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(true);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set(["default"]));
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [movingDoc, setMovingDoc] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [apiKey, setApiKey] = useState(() => localStorage.getItem("chatrag_api_key") || "");
  const [apiKeyGroq, setApiKeyGroq] = useState(() => localStorage.getItem("chatrag_api_key_groq") || localStorage.getItem("chatrag_api_key") || "");
  const [apiKeyOpenAI, setApiKeyOpenAI] = useState(() => localStorage.getItem("chatrag_api_key_openai") || "");
  const [apiKeyGemini, setApiKeyGemini] = useState(() => localStorage.getItem("chatrag_api_key_gemini") || "");
  const [apiKeyOpenRouter, setApiKeyOpenRouter] = useState(() => localStorage.getItem("chatrag_api_key_openrouter") || "");
  const [apiKeyCerebras, setApiKeyCerebras] = useState(() => localStorage.getItem("chatrag_api_key_cerebras") || "");
  const [apiKeyAnthropic, setApiKeyAnthropic] = useState(() => localStorage.getItem("chatrag_api_key_anthropic") || "");
  const [serverProviders, setServerProviders] = useState<Record<string, boolean>>({});
  const [orModels, setOrModels] = useState<{id:string,label:string,note:string}[]>(OPENROUTER_MODELS_FALLBACK);
  const [orLoading, setOrLoading] = useState(false);

  // Models available for "regenerate with a different model", only providers with
  // a configured key (local or server .env), since offering a model that will just
  // fail on click isn't useful. Ollama is always available (no key needed).
  const availableModelsForRegenerate = useMemo(() => {
    const list: { id: string; label: string; providerLabel: string }[] = LOCAL_MODELS.map((m) => ({
      id: m.id, label: m.label, providerLabel: "Ollama",
    }));
    const providerDefs: { id: string; label: string; key: string; models: { id: string; label: string }[] }[] = [
      { id: "groq", label: "Groq", key: apiKeyGroq, models: GROQ_MODELS },
      { id: "cerebras", label: "Cerebras", key: apiKeyCerebras, models: CEREBRAS_MODELS },
      { id: "openai", label: "OpenAI", key: apiKeyOpenAI, models: OPENAI_MODELS },
      { id: "gemini", label: "Gemini", key: apiKeyGemini, models: GEMINI_MODELS },
      { id: "openrouter", label: "OpenRouter", key: apiKeyOpenRouter, models: orModels },
      { id: "anthropic", label: "Anthropic", key: apiKeyAnthropic, models: ANTHROPIC_MODELS },
    ];
    for (const p of providerDefs) {
      if (p.key.trim() || serverProviders[p.id]) {
        list.push(...p.models.map((m) => ({ id: m.id, label: m.label, providerLabel: p.label })));
      }
    }
    return list;
  }, [apiKeyGroq, apiKeyCerebras, apiKeyOpenAI, apiKeyGemini, apiKeyOpenRouter, apiKeyAnthropic, orModels, serverProviders]);

  const [modelMenuView, setModelMenuView] = useState<"providers" | "ollama" | "groq" | "openai" | "gemini" | "openrouter" | "cerebras" | "anthropic">("providers");
  const [editingProviderKey, setEditingProviderKey] = useState<string | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [resetCodeInfo, setResetCodeInfo] = useState<{ email: string; code: string; expiresAt: number } | null>(null);
  const [memoryPanelOpen, setMemoryPanelOpen] = useState(false);
  const [memoryTab, setMemoryTab] = useState<"global" | "chat">("global");
  const [chatNoteInputs, setChatNoteInputs] = useState<Record<string, string>>({});
  const [expandedChatNotes, setExpandedChatNotes] = useState<Set<string>>(new Set());
  const [kbBrowserOpen, setKbBrowserOpen] = useState(false);
  const [kbBrowserFolder, setKbBrowserFolder] = useState<string | null>(null);
  const [kbBrowserSearch, setKbBrowserSearch] = useState("");
  const [kbViewerDoc, setKbViewerDoc] = useState<KBDocument | null>(null);
  const [kbViewerContent, setKbViewerContent] = useState<
    | { kind: "pdf" | "image"; url: string }
    | { kind: "html"; html: string }
    | { kind: "text"; text: string }
    | { kind: "loading" }
    | { kind: "error" }
    | null
  >(null);
  const [kbBrowserConfirmDeleteDoc, setKbBrowserConfirmDeleteDoc] = useState<string | null>(null);
  const [memories, setMemories] = useState<{ id: string; content: string; created_at: number }[]>([]);
  const [newMemory, setNewMemory] = useState("");
  const [memParticles, setMemParticles] = useState<string[]>([]);
  const avatarBtnRef = useRef<HTMLButtonElement>(null);

  const refreshMemories = async () => {
    try {
      const r = await fetch("/memory");
      if (r.ok) setMemories(await r.json());
    } catch {}
  };
  const addMemory = async () => {
    const c = newMemory.trim();
    if (!c) return;
    const r = await fetch("/memory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: c }) });
    if (r.ok) { setNewMemory(""); refreshMemories(); }
    else { const err = await r.json().catch(() => ({})); addToast(err?.detail || S.memorySaveFailed, "error"); }
  };
  const deleteMemory = async (id: string) => {
    const r = await fetch(`/memory/${id}`, { method: "DELETE" });
    if (r.ok) refreshMemories();
  };
  const addChatNote = (chatId: string, text: string) => {
    const t = text.trim();
    if (!chatId || !t) return;
    setChats((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== chatId) return c;
        const existing = Array.isArray(c.notes) ? c.notes : c.notes ? [c.notes as unknown as string] : [];
        return { ...c, notes: [...existing, t] };
      });
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
    setChatNoteInputs((prev) => ({ ...prev, [chatId]: "" }));
  };
  const deleteChatNote = (chatId: string, idx: number) => {
    if (!chatId) return;
    setChats((prev) => {
      const updated = prev.map((c) => {
        if (c.id !== chatId) return c;
        const existing = Array.isArray(c.notes) ? c.notes : c.notes ? [c.notes as unknown as string] : [];
        return { ...c, notes: existing.filter((_, i) => i !== idx) };
      });
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
  };
  const clearChatNotes = (chatId: string) => {
    if (!chatId) return;
    setChats((prev) => {
      const updated = prev.map((c) => (c.id === chatId ? { ...c, notes: [] } : c));
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
  };
  const toggleChatNoteExpand = (chatId: string) => {
    setExpandedChatNotes((prev) => {
      const next = new Set(prev);
      if (next.has(chatId)) next.delete(chatId);
      else next.add(chatId);
      return next;
    });
  };
  useEffect(() => { refreshMemories(); }, []);
  useEffect(() => {
    if (!memoryPanelOpen || memoryTab !== "chat") return;
    const id = activeChatId ?? chats[0]?.id;
    if (id) setExpandedChatNotes((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }, [memoryPanelOpen, memoryTab, activeChatId]);

  useEffect(() => {
    fetch("/chat/providers").then(r => r.ok ? r.json() : {}).then(setServerProviders).catch(() => {});
  }, []);

  useEffect(() => {
    sessionStorage.setItem("uploadJobs", JSON.stringify(uploadJobs));
  }, [uploadJobs]);

  useEffect(() => {
    const raw = sessionStorage.getItem("uploadJobs");
    if (!raw) return;
    try {
      const saved: UploadJob[] = JSON.parse(raw);
      if (!saved.length) return;
      setUploadJobs(saved);
      saved
        .filter((j) => !["completed", "failed"].includes(j.status))
        .forEach((j) => pollJob(j.jobId, j.filename));
    } catch {}
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const profileRef = useRef<HTMLDivElement>(null);
  const chatFileInputRef = useRef<HTMLInputElement>(null);
  const kbSectionRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const sendLockRef = useRef(false);
  const pollIntervalsRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const userScrolledRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const addToast = useCallback((msg: string, type: Toast["type"] = "info") => {
    const id = Date.now().toString();
    setToasts((prev) => [...prev, { id, msg, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pollJob = useCallback((jobId: string, filename: string) => {
    if (pollIntervalsRef.current.has(jobId)) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/ingest/jobs/${jobId}`);
        if (!res.ok) return;
        const data = await res.json();
        const status = data.status as UploadJob["status"];
        const progress = data.progress !== undefined ? parseInt(data.progress) : undefined;
        setUploadJobs((prev) => prev.map((j) => {
          if (j.jobId !== jobId) return j;
          const progressChanged = progress !== undefined && progress !== j.progress;
          return { ...j, status, step: data.step, error: data.error, progress, progressAt: progressChanged ? Date.now() : j.progressAt };
        }));
        if (status === "completed") {
          addToast(`"${filename}" is ready to query`, "success");
          clearInterval(interval);
          pollIntervalsRef.current.delete(jobId);
        } else if (status === "failed") {
          const isCancelled = data.error === "Cancelled by user";
          if (!isCancelled) addToast(`"${filename}" failed to process`, "error");
          clearInterval(interval);
          pollIntervalsRef.current.delete(jobId);
        }
      } catch {
        clearInterval(interval);
        pollIntervalsRef.current.delete(jobId);
      }
    }, 2000);
    pollIntervalsRef.current.set(jobId, interval);
  }, [addToast]);

  const cancelJob = useCallback(async (jobId: string) => {
    const iv = pollIntervalsRef.current.get(jobId);
    if (iv) { clearInterval(iv); pollIntervalsRef.current.delete(jobId); }
    await fetch(`/ingest/jobs/${jobId}`, { method: "DELETE" }).catch(() => {});
    setUploadJobs((prev) => prev.map((j) => j.jobId === jobId ? { ...j, status: "failed", error: "Cancelled by user" } : j));
  }, []);

  const loadKbDocs = useCallback(async () => {
    setKbLoading(true);
    try {
      const res = await fetch("/ingest/documents");
      if (res.ok) setKbDocs(await res.json());
    } finally {
      setKbLoading(false);
    }
  }, []);

  const fetchCollections = useCallback(async () => {
    const res = await fetch("/ingest/collections");
    if (res.ok) setCollections(await res.json());
  }, []);

  const fetchSuggestions = useCallback(async (scope: ChatScope, lang?: Lang) => {
    setLoadingSuggestions(true);
    try {
      const params = new URLSearchParams();
      if (scope.type === "selected") params.set("collections", scope.collections.map(encodeURIComponent).join(","));
      params.set("lang", lang || "vi");
      const res = await fetch(`/chat/suggestions?${params}`);
      if (res.ok) setSuggestions(await res.json());
    } finally {
      setLoadingSuggestions(false);
    }
  }, []);

  const stopGeneration = useCallback(() => {
    abortControllerRef.current?.abort();
    setIsProcessing(false);
    setIsStreaming(false);
    setReadingSources([]);
    streamingChatIdRef.current = null;
    sendLockRef.current = false;
  }, []);

  const submitFeedback = useCallback((messageId: string, question: string, answer: string, rating: "up" | "down", model: string | undefined, documentIds: string[]) => {
    setChats((prev) => {
      const updated = prev.map((c) => ({
        ...c,
        messages: c.messages.map((m) => (m.id === messageId ? { ...m, feedback: rating } : m)),
      }));
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, feedback: rating } : m)));
    addToast(rating === "up" ? S.feedbackGoodTitle : S.feedbackBadTitle, "success");
    fetch("/chat/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, answer, rating, model, document_ids: documentIds }),
    }).then((r) => { if (!r.ok) addToast(S.feedbackSaveFailed, "error"); }).catch(() => addToast("Feedback lưu thất bại", "error"));
  }, [currentUser?.id, addToast, S]);

  const deleteKbDoc = useCallback(async (docId: string, name: string) => {
    await fetch(`/ingest/documents/${docId}`, { method: "DELETE" });
    setKbDocs((prev) => prev.filter((d) => d.document_id !== docId));
    addToast(`Deleted "${name}"`, "info");
  }, [addToast]);

  const renameFolder = useCallback(async (oldName: string, newName: string) => {
    try {
      const res = await fetch(`/ingest/collections/${encodeURIComponent(oldName)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_name: newName }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      addToast(`Đổi tên thất bại: ${err}`, "error");
      return;
    }
    setKbFilter((f) => (f === oldName ? newName : f));
    setPendingFolders((prev) => prev.map((f) => (f === oldName ? newName : f)));
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(oldName)) { next.delete(oldName); next.add(newName); }
      return next;
    });
    addToast(`Đã đổi tên thành "${newName}"`, "success");
    await fetchCollections();
    await loadKbDocs();
  }, [fetchCollections, loadKbDocs, addToast]);

  const deleteFolder = useCallback(async (name: string) => {
    await fetch(`/ingest/collections/${encodeURIComponent(name)}`, { method: "DELETE" });
    setKbFilter((f) => (f === name ? null : f));
    setPendingFolders((prev) => prev.filter((f) => f !== name));
    setExpandedFolders((prev) => { const next = new Set(prev); next.delete(name); return next; });
    setConfirmingDelete(null);
    await fetchCollections();
    await loadKbDocs();
  }, [fetchCollections, loadKbDocs]);

  // The parent group ("AanJSC_Documents") isn't a real collection, it's just a
  // shared name prefix, so "renaming" it means renaming every child's prefix
  // in one batch (e.g. "AanJSC_Documents/Engineering" -> "NewName/Engineering").
  const renameFolderGroup = useCallback(async (oldPrefix: string, newPrefix: string, childFullNames: string[]) => {
    try {
      await Promise.all(
        childFullNames.map((fullName) => {
          const label = fullName.slice(oldPrefix.length + 1);
          return fetch(`/ingest/collections/${encodeURIComponent(fullName)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ new_name: `${newPrefix}/${label}` }),
          }).then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); });
        })
      );
      addToast(`Đã đổi tên thành "${newPrefix}"`, "success");
    } catch (err) {
      addToast(`Đổi tên thất bại: ${err}`, "error");
    }
    await fetchCollections();
    await loadKbDocs();
  }, [fetchCollections, loadKbDocs, addToast]);

  // Deletes every child collection under a grouped parent folder (e.g. all of
  // "AanJSC_Documents/Engineering", "AanJSC_Documents/Finance", ...) in one action.
  const deleteFolderGroup = useCallback(async (childNames: string[]) => {
    await Promise.all(childNames.map((n) => fetch(`/ingest/collections/${encodeURIComponent(n)}`, { method: "DELETE" })));
    setKbFilter((f) => (f && childNames.includes(f) ? null : f));
    setPendingFolders((prev) => prev.filter((f) => !childNames.includes(f)));
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      childNames.forEach((n) => next.delete(n));
      return next;
    });
    setConfirmingDelete(null);
    await fetchCollections();
    await loadKbDocs();
  }, [fetchCollections, loadKbDocs]);

  const moveDocument = useCallback(async (docId: string, targetCollection: string) => {
    const res = await fetch(`/ingest/documents/${docId}/collection`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collection: targetCollection }),
    });
    if (!res.ok) addToast((await res.json().catch(() => null))?.detail || S.moveFailed, "error");
    setMovingDoc(null);
    await fetchCollections();
    await loadKbDocs();
  }, [fetchCollections, loadKbDocs]);

  const folderMap = useMemo(() => {
    const map: Record<string, KBDocument[]> = {};
    for (const doc of kbDocs) {
      const col = doc.collection || "default";
      if (!map[col]) map[col] = [];
      map[col].push(doc);
    }
    for (const col of collections) {
      if (!map[col.name]) map[col.name] = [];
    }
    for (const pf of pendingFolders) {
      if (!map[pf]) map[pf] = [];
    }
    return map;
  }, [kbDocs, collections, pendingFolders]);

  // Collections named "Parent/Child" (e.g. "AanJSC_Documents/Engineering") are
  // grouped under a virtual parent node in the sidebar instead of sitting as flat,
  // unrelated-looking top-level folders next to e.g. "ESL" or "EBooks(PDF)2026".
  const folderGroups = useMemo(() => {
    const flat: [string, KBDocument[]][] = [];
    const groups: Record<string, { fullName: string; label: string; files: KBDocument[] }[]> = {};
    for (const [name, files] of Object.entries(folderMap)) {
      const slashIdx = name.indexOf("/");
      if (slashIdx === -1) {
        flat.push([name, files]);
      } else {
        const parent = name.slice(0, slashIdx);
        const label = name.slice(slashIdx + 1);
        (groups[parent] ??= []).push({ fullName: name, label, files });
      }
    }
    type Entry =
      | { kind: "flat"; name: string; files: KBDocument[] }
      | { kind: "group"; name: string; totalCount: number; children: { fullName: string; label: string; files: KBDocument[] }[] };
    const entries: Entry[] = flat.map(([name, files]) => ({ kind: "flat", name, files }));
    for (const [parent, children] of Object.entries(groups)) {
      children.sort((a, b) => a.label.localeCompare(b.label));
      entries.push({ kind: "group", name: parent, totalCount: children.reduce((sum, c) => sum + c.files.length, 0), children });
    }
    entries.sort((a, b) => (a.name === "default" ? -1 : b.name === "default" ? 1 : a.name.localeCompare(b.name)));
    return entries;
  }, [folderMap]);

  // Renders one folder row + its expanded file list. `folderName` is the real
  // collection name used for all backend calls; `displayName` is what's shown (for
  // grouped children this is just the short label, e.g. "Engineering" instead of
  // "AanJSC_Documents/Engineering").
  const renderFolderRow = (folderName: string, displayName: string, files: KBDocument[], indent = false) => {
    const isExpanded = expandedFolders.has(folderName);
    const isPending = pendingFolders.includes(folderName) && !collections.some(c => c.name === folderName);
    const isKbSelected = kbFilter === folderName;
    return (
      <div key={folderName} className="mb-0.5" style={indent ? { marginLeft: 14 } : undefined}>
        <div
          className="group/folder flex items-center gap-1.5 px-2 py-1.5 rounded-lg"
          style={{ background: isKbSelected ? "rgba(59,130,246,0.1)" : "transparent" }}
         
         
        >
          <button
            onClick={() => setExpandedFolders((prev) => {
              const next = new Set(prev);
              next.has(folderName) ? next.delete(folderName) : next.add(folderName);
              return next;
            })}
            className="flex-shrink-0"
            style={{ color: "#4a9eff" }}
          >
            {isExpanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
          </button>
          <FolderOpen size={11} style={{ color: isKbSelected ? "#93c5fd" : "#6b9fd4", flexShrink: 0 }} />
          {renamingFolder === folderName ? (
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                  const val = renameValue.trim();
                  setRenamingFolder(null);
                  if (val && val !== folderName) renameFolder(folderName, val);
                }
                if (e.key === "Escape") setRenamingFolder(null);
              }}
              onBlur={() => setRenamingFolder(null)}
              className="flex-1 text-[11px] bg-transparent outline-none"
              style={{ border: "0.5px solid rgba(59,130,246,0.4)", borderRadius: 4, padding: "1px 4px", color: "#c7c7cc" }}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <button
              className="flex-1 text-left text-[11px] truncate"
              style={{ color: isKbSelected ? "#93c5fd" : "#c7c7cc" }}
              onClick={() => setKbFilter(kbFilter === folderName ? null : folderName)}
            >
              {displayName}
              {isPending && <span style={{ color: "var(--muted-foreground)", fontSize: 9 }}> ·{S.newFolderBadge}</span>}
            </button>
          )}
          <span className="text-[9px] flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>{files.length}</span>
          {confirmingDelete === folderName ? (
            <div className="flex items-center gap-1 flex-shrink-0">
              <span className="text-[9px]" style={{ color: "#f87171" }}>{S.deleteFolderConfirm}</span>
              <button
                onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); requestKbDelete(() => deleteFolder(folderName)); }}
                className="px-1.5 py-0.5 rounded text-[9px] font-medium"
                style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
              >
                {S.yes}
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); }}
                className="px-1.5 py-0.5 rounded text-[9px]"
                style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}
              >
                {S.no}
              </button>
            </div>
          ) : (
            <div className="opacity-0 group-hover/folder:opacity-100 flex gap-0.5 flex-shrink-0">
              {canRenameFolders ? (
                <button
                  onClick={(e) => { e.stopPropagation(); setRenamingFolder(folderName); setRenameValue(folderName); }}
                  className="p-0.5 rounded"
                  style={{ color: "#86868B" }}
                  title={S.renameFolder} aria-label={S.renameFolder}
                 
                 
                >
                  <Pencil size={9} />
                </button>
              ) : (
                <button
                  onClick={(e) => { e.stopPropagation(); setRenameRequestTarget({ name: folderName, displayName }); setRenameRequestNewName(displayName); }}
                  className="p-0.5 rounded"
                  style={{ color: "#86868B" }}
                  title={S.requestRename} aria-label={S.requestRename}
                 
                 
                >
                  <Send size={9} />
                </button>
              )}
              {canActOnCollection(folderName) ? (
                <button
                  onClick={(e) => { e.stopPropagation(); setConfirmingDelete(folderName); }}
                  className="p-0.5 rounded"
                  style={{ color: "#86868B" }}
                  title={S.deleteFolder} aria-label={S.deleteFolder}
                 
                 
                >
                  <Trash2 size={9} />
                </button>
              ) : (
                <button
                  onClick={(e) => { e.stopPropagation(); submitDeleteRequest(folderName, null, null); }}
                  className="p-0.5 rounded"
                  style={{ color: "#86868B" }}
                  title={S.requestDeleteFolder} aria-label={S.requestDeleteFolder}
                 
                 
                >
                  <Trash2 size={9} />
                </button>
              )}
            </div>
          )}
        </div>

        {isExpanded && (
          <div>
            {files.map((doc) => {
              const name = doc.source.split(/[\\/]/).pop() || doc.document_id.slice(0, 12);
              return (
                <div
                  key={doc.document_id}
                  className="group/file flex items-center gap-1.5 pl-6 pr-2 py-1 rounded-lg"
                 
                 
                >
                  {fileIcon(name)}
                  <span className="flex-1 truncate text-[10px]" style={{ color: "var(--muted-foreground)" }} title={name}>{name}</span>
                  {movingDoc === doc.document_id ? (
                    <select
                      autoFocus
                      onChange={(e) => { if (e.target.value) moveDocument(doc.document_id, e.target.value); }}
                      onBlur={() => setMovingDoc(null)}
                      className="text-[10px] rounded"
                      style={{ background: "#1c1c1e", border: "1px solid rgba(59,130,246,0.4)", color: "#c7c7cc", padding: "1px 3px", maxWidth: 80, outline: "none" }}
                    >
                      <option value="">{S.moveToPlaceholder}</option>
                      {Object.keys(folderMap).filter((f) => f !== folderName).map((f) => (
                        <option key={f} value={f}>{f}</option>
                      ))}
                    </select>
                  ) : (
                    <div className="opacity-0 group-hover/file:opacity-100 flex gap-0.5 flex-shrink-0">
                      <button
                        onClick={() => setMovingDoc(doc.document_id)}
                        className="p-0.5 rounded"
                        style={{ color: "#86868B" }}
                        title={S.moveToFolder} aria-label={S.moveToFolder}
                      >
                        <ArrowRight size={9} />
                      </button>
                      {canActOnCollection(folderName) ? (
                        <button
                          onClick={() => requestKbDelete(() => deleteKbDoc(doc.document_id, name))}
                          className="p-0.5 rounded"
                          style={{ color: "#86868B" }}
                          title={S.deleteFile} aria-label={S.deleteFile}
                         
                         
                        >
                          <Trash2 size={9} />
                        </button>
                      ) : (
                        <button
                          onClick={() => submitDeleteRequest(folderName, doc.document_id, name)}
                          className="p-0.5 rounded"
                          style={{ color: "#86868B" }}
                          title={S.requestDeleteFile} aria-label={S.requestDeleteFile}
                         
                         
                        >
                          <Send size={9} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {files.length === 0 && (
              <p className="pl-6 py-1 text-[10px]" style={{ color: "var(--muted-foreground)" }}>{S.emptyFolder}</p>
            )}
          </div>
        )}
      </div>
    );
  };

  // Row for a single collection inside the Knowledge Base browser modal (not the
  // sidebar). `matchCount` is pre-computed by the caller since it depends on the
  // current search text, which differs between a flat folder and a grouped child.
  const renderKbBrowserFolderRow = (name: string, displayName: string, docs: KBDocument[], matchCount: number, indent = false) => (
    <div key={name} className="group/kbf flex items-center gap-2 px-3 py-2.5 rounded-lg hover:bg-white/5" style={indent ? { marginLeft: 20 } : undefined}>
      {currentUser?.role === "admin" && (
        <input
          type="checkbox"
          checked={selectedKbFolders.has(name)}
          onChange={(e) => {
            e.stopPropagation();
            setSelectedKbFolders((prev) => {
              const next = new Set(prev);
              next.has(name) ? next.delete(name) : next.add(name);
              return next;
            });
          }}
          onClick={(e) => e.stopPropagation()}
          className="shrink-0"
          style={{ accentColor: "#3B82F6" }}
        />
      )}
      <FolderOpen size={14} style={{ color: "#fbbf24", flexShrink: 0 }} />
      {renamingFolder === name ? (
        <input
          autoFocus
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") { const v = renameValue.trim(); setRenamingFolder(null); if (v && v !== name) renameFolder(name, v); }
            if (e.key === "Escape") setRenamingFolder(null);
          }}
          onBlur={() => setRenamingFolder(null)}
          onClick={(e) => e.stopPropagation()}
          className="flex-1 text-[12px] bg-transparent outline-none"
          style={{ border: "0.5px solid rgba(59,130,246,0.4)", borderRadius: 4, padding: "1px 4px", color: "#f5f5f7" }}
        />
      ) : (
        <button
          className="flex-1 text-left text-[12px] font-medium truncate"
          style={{ color: "#f5f5f7" }}
          onClick={() => setKbBrowserFolder(name)}
        >
          {displayName}
        </button>
      )}
      <span className="text-[10px] shrink-0" style={{ color: "#86868B" }}>{S.filesCount(matchCount)}</span>
      {confirmingDelete === name ? (
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px]" style={{ color: "#f87171" }}>{S.deleteFolderConfirm}</span>
          <button onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); requestKbDelete(() => deleteFolder(name)); }} className="px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}>{S.yes}</button>
          <button onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); }} className="px-1.5 py-0.5 rounded text-[10px]" style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}>✕</button>
        </div>
      ) : (
        <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover/kbf:opacity-100 transition-opacity">
          {canRenameFolders ? (
            <button onClick={(e) => { e.stopPropagation(); setRenamingFolder(name); setRenameValue(name); }} className="p-1 rounded hover:bg-white/10" title={S.renameFolder} aria-label={S.renameFolder}>
              <Pencil size={11} style={{ color: "#86868B" }} />
            </button>
          ) : (
            <button onClick={(e) => { e.stopPropagation(); setRenameRequestTarget({ name, displayName }); setRenameRequestNewName(displayName); }} className="p-1 rounded hover:bg-white/10" title={S.requestRename} aria-label={S.requestRename}>
              <Send size={11} style={{ color: "#86868B" }} />
            </button>
          )}
          {canActOnCollection(name) ? (
            <button onClick={(e) => { e.stopPropagation(); setConfirmingDelete(name); }} className="p-1 rounded hover:bg-white/10" title={S.deleteFolder} aria-label={S.deleteFolder}>
              <Trash2 size={11} style={{ color: "#86868B" }} />
            </button>
          ) : (
            <button onClick={(e) => { e.stopPropagation(); submitDeleteRequest(name, null, null); }} className="p-1 rounded hover:bg-white/10" title={S.requestDeleteFolder} aria-label={S.requestDeleteFolder}>
              <Trash2 size={11} style={{ color: "#86868B" }} />
            </button>
          )}
        </div>
      )}
    </div>
  );

  useEffect(() => { activeChatIdRef.current = activeChatId; }, [activeChatId]);
  useEffect(() => { chatsRef.current = chats; }, [chats]);

  useEffect(() => {
    if (modelMenuOpen) {
      const currentProvider = getProviderOfModel(activeModel);
      setModelMenuView(currentProvider);
      setEditingProviderKey(null);
    }
  }, [modelMenuOpen, activeModel]);

  useEffect(() => {
    if (userScrolledRef.current) return;
    messagesEndRef.current?.scrollIntoView({ behavior: isStreaming ? "auto" : "smooth" });
  }, [messages, isProcessing, isStreaming]);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (modelMenuRef.current?.contains(e.target as Node)) return;
      setModelMenuOpen(false);
      setModelSettingsOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [modelMenuOpen]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (exportMenuRef.current?.contains(e.target as Node)) return;
      setExportMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [exportMenuOpen]);

  useEffect(() => {
    if (!templateMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (templateMenuRef.current?.contains(e.target as Node)) return;
      setTemplateMenuOpen(false);
      setAddingTemplate(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [templateMenuOpen]);

  useEffect(() => { if (!templateMenuOpen) setTemplateSearch(""); }, [templateMenuOpen]);

  const applyTemplate = (t: PromptTemplate, send = false) => {
    const placeholder = t.prompt.match(/\[[^\]]+\]/);
    let combined: string;
    let selectRange: [number, number] | null = null;
    if (placeholder && input.trim()) {
      // A blank already exists in the template, drop what the user typed
      // into it so the result reads as one sentence instead of two glued
      // together ("Tóm tắt tài liệu: " + "báo cáo Q4" looked clumsier than
      // "Tóm tắt báo cáo Q4 thành...").
      combined = t.prompt.replace(placeholder[0], input.trim());
    } else if (placeholder) {
      combined = t.prompt;
      selectRange = [placeholder.index!, placeholder.index! + placeholder[0].length];
    } else {
      // Legacy/custom templates without a "[...]" blank: old prefix+append behavior.
      combined = input.trim() ? `${t.prompt}${input}` : t.prompt;
    }
    setTemplateMenuOpen(false);
    // Sending a template with its blank still unfilled (empty input, no
    // placeholder to substitute) produces a vague request with no specific
    // document/topic, sending the RAG search off in random directions instead
    // of failing loudly. Only allow one-click send when there's actual content.
    if (send && input.trim()) {
      setInput("");
      sendMessage(combined);
      return;
    }
    setInput(combined);
    setTimeout(() => {
      textareaRef.current?.focus();
      autoResize();
      if (selectRange) textareaRef.current?.setSelectionRange(selectRange[0], selectRange[1]);
    }, 0);
  };

  const addTemplate = () => {
    const name = newTemplateName.trim();
    const prompt = newTemplatePrompt.trim();
    if (!name || !prompt) return;
    const updated = editingTemplateId
      ? promptTemplates.map((t) => (t.id === editingTemplateId ? { ...t, name, prompt } : t))
      : [...promptTemplates, { id: Date.now().toString(36), name, prompt }];
    setPromptTemplates(updated);
    savePromptTemplates(updated);
    setNewTemplateName("");
    setNewTemplatePrompt("");
    setAddingTemplate(false);
    setEditingTemplateId(null);
  };

  const startEditTemplate = (t: PromptTemplate) => {
    setEditingTemplateId(t.id);
    setNewTemplateName(t.name);
    setNewTemplatePrompt(t.prompt);
    setAddingTemplate(true);
  };

  const deleteTemplate = (id: string) => {
    const updated = promptTemplates.filter((t) => t.id !== id);
    setPromptTemplates(updated);
    savePromptTemplates(updated);
  };

  const togglePinTemplate = (id: string) => {
    const updated = promptTemplates.map((t) => (t.id === id ? { ...t, pinned: !t.pinned } : t));
    setPromptTemplates(updated);
    savePromptTemplates(updated);
  };

  // Pinned templates float to the top (stable order within each group); a search
  // box only shows up once the list is long enough that scanning it gets tedious.
  const visibleTemplates = useMemo(() => {
    // Only apply the filter when the search box is actually shown (list > 6) , 
    // otherwise deleting templates down to a short list while a search term was
    // still active hides the (now invisible) search box but leaves its stale
    // filter in effect, stranding the user at an unclearable "no results" state.
    const q = promptTemplates.length > 6 ? templateSearch.trim().toLowerCase() : "";
    const filtered = q
      ? promptTemplates.filter((t) => t.name.toLowerCase().includes(q) || t.prompt.toLowerCase().includes(q))
      : promptTemplates;
    return [...filtered].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
  }, [promptTemplates, templateSearch]);

  useEffect(() => { if (!profileOpen) setLangMenuOpen(false); }, [profileOpen]);
  useEffect(() => {
    if (!profileOpen) return;
    const close = (e: MouseEvent) => {
      if (profileRef.current?.contains(e.target as Node)) return;
      setProfileOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [profileOpen]);

  useEffect(() => {
    fetchCollections();
    fetchSuggestions({ type: "all" }, uiLang);
    loadKbDocs();
    loadRenameRequests();
    fetch("/chat/models")
      .then((r) => r.ok ? r.json() : { models: [] })
      .then((data) => setOllamaModels(data.models ?? []))
      .catch(() => {});
  }, []);

  // Fetches the file through the app's own authenticated fetch (window.fetch is
  // globally patched to attach the Bearer token) instead of pointing an
  // <iframe>/<img> straight at the API URL, a raw resource load can't carry a
  // custom Authorization header, which previously rendered as a raw
  // "Missing or invalid Authorization header" JSON error inside the viewer.
  const kbViewerObjectUrlRef = useRef<string | null>(null);
  useEffect(() => {
    if (kbViewerObjectUrlRef.current) {
      URL.revokeObjectURL(kbViewerObjectUrlRef.current);
      kbViewerObjectUrlRef.current = null;
    }
    if (!kbViewerDoc) { setKbViewerContent(null); return; }
    let cancelled = false;
    setKbViewerContent({ kind: "loading" });
    const filename = kbViewerDoc.source.split("/").pop()?.split("\\").pop() || kbViewerDoc.source;
    const ext = filename.split(".").pop()?.toLowerCase() || "";
    const fileUrl = `/ingest/documents/${kbViewerDoc.document_id}/file`;

    (async () => {
      try {
        const res = await fetch(fileUrl);
        if (!res.ok) { if (!cancelled) setKbViewerContent({ kind: "error" }); return; }
        const blob = await res.blob();
        if (cancelled) return;

        if (ext === "pdf" || ["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) {
          const url = URL.createObjectURL(blob);
          kbViewerObjectUrlRef.current = url;
          setKbViewerContent({ kind: ext === "pdf" ? "pdf" : "image", url });
        } else if (ext === "docx") {
          // Lazy-loaded, most users never open a docx preview in a session,
          // so this ~150KB parser shouldn't bloat the initial page bundle.
          const mammoth = await import("mammoth");
          const buf = await blob.arrayBuffer();
          const { value: html } = await mammoth.convertToHtml({ arrayBuffer: buf });
          if (!cancelled) setKbViewerContent({ kind: "html", html });
        } else if (ext === "xlsx" || ext === "xls") {
          const XLSX = await import("xlsx");
          const buf = await blob.arrayBuffer();
          const wb = XLSX.read(buf, { type: "array" });
          const html = wb.SheetNames.map((name) => {
            const sheet = wb.Sheets[name];
            return `<h3>${name}</h3>` + XLSX.utils.sheet_to_html(sheet);
          }).join("<hr/>");
          if (!cancelled) setKbViewerContent({ kind: "html", html });
        } else if (["csv", "txt", "md", "json"].includes(ext)) {
          const text = await blob.text();
          if (!cancelled) setKbViewerContent({ kind: "text", text });
        } else {
          if (!cancelled) setKbViewerContent({ kind: "error" });
        }
      } catch {
        if (!cancelled) setKbViewerContent({ kind: "error" });
      }
    })();

    return () => { cancelled = true; };
  }, [kbViewerDoc]);

  useEffect(() => {
    const m = input.match(/https?:\/\/[^\s]+/);
    if (m) {
      try {
        const domain = new URL(m[0]).hostname;
        setBrowsePreview({ url: m[0], domain });
      } catch {
        setBrowsePreview(null);
      }
    } else {
      setBrowsePreview(null);
    }
  }, [input]);

  useEffect(() => {
    if (modelMenuView !== "openrouter") return;
    setOrLoading(true);
    fetch("https://openrouter.ai/api/v1/models")
      .then((r) => r.json())
      .then((data) => {
        const free = (data.data || [])
          .filter((m: any) => m.id.endsWith(":free"))
          .sort((a: any, b: any) => (b.context_length || 0) - (a.context_length || 0))
          .slice(0, 10)
          .map((m: any) => ({
            id: m.id,
            label: (m.name || m.id.split("/")[1] || m.id).replace(/:free$/i, ""),
            note: "Free",
          }));
        if (free.length > 0) setOrModels(free);
      })
      .catch(() => {})
      .finally(() => setOrLoading(false));
  }, [modelMenuView]);

  const serverSyncReadyRef = useRef(false);

  useEffect(() => {
    fetch("/chat/sessions")
      .then((r) => r.json())
      .then((serverChats: Chat[]) => {
        // The server response is authoritative once it arrives, including an
        // empty array, which is the normal, expected state for a brand-new
        // account. Only bailing out on a genuinely malformed response (not an
        // empty one) previously left a previous account's cached chats on
        // screen for any user with zero real sessions of their own.
        if (Array.isArray(serverChats)) {
          const cleaned = stripChatImagesForStorage(serverChats);
          setChats(cleaned);
          saveChatsToStorage(cleaned, currentUser?.id);
        }
      })
      .catch(() => {})
      .finally(() => { serverSyncReadyRef.current = true; setChatsSynced(true); });
  }, []);

  useEffect(() => {
    if (!serverSyncReadyRef.current) return;
    const t = setTimeout(() => {
      fetch("/chat/sessions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(stripChatImagesForStorage(chats)),
      }).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [chats]);

  const autoResize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  };

  const persistChat = useCallback((chatId: string, updatedMessages: Message[]) => {
    setChats((prev) => {
      const updated = prev.map((c) => c.id === chatId ? { ...c, messages: updatedMessages } : c);
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
  }, []);

  const attachChatImages = async (files: File[]) => {
    if (!files.length) return;
    setImageError("");
    const room = Math.max(0, 4 - pendingImagesRef.current.length);
    if (files.length > room) setImageError(S.imageTooMany);
    const accepted = files.slice(0, room);
    const next: ChatImageDraft[] = [];
    for (const file of accepted) {
      try {
        next.push(await readFileAsChatImage(file));
      } catch (err: unknown) {
        const code = err && typeof err === "object" && "code" in err ? String((err as { code: string }).code) : "image_invalid";
        setImageError(imageErrorText(code, IMAGE_ERROR_LABELS(S), S.imageInvalid));
      }
    }
    if (!next.length) return;
    rememberImagePreviews(next);
    setPendingImages((prev) => [...prev, ...next].slice(0, 4));
  };

  useEffect(() => {
    if (!pendingImages.length) {
      setVisionWarning("");
      setVisionCapability(null);
      return;
    }
    let cancelled = false;
    const model = encodeURIComponent(migrateModel(activeModel));
    fetch(`/chat/vision-capability?model=${model}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("capability");
        return res.json();
      })
      .then((data: VisionCapability) => {
        if (cancelled) return;
        setVisionCapability(data);
        setVisionWarning(data.can_see_images ? "" : S.imageModelCannotSee);
      })
      .catch(() => {
        if (cancelled) return;
        setVisionCapability(null);
        setVisionWarning(S.imageCapabilityUnknown);
      });
    return () => { cancelled = true; };
  }, [pendingImages.length, activeModel, S.imageModelCannotSee, S.imageCapabilityUnknown]);

  const sendMessage = async (text?: string, modelOverride?: string, forceWeb?: boolean, baseMessages?: Message[], imagesOverride?: ChatImageDraft[]) => {
    const fromComposer = text === undefined && imagesOverride === undefined;
    const imagesForTurn = imagesOverride ?? (fromComposer ? pendingImagesRef.current : []);
    const content = (text ?? input).trim();
    // sendLockRef closes the gap between this check and setIsProcessing(true)
    // actually committing, without it, a fast double Enter (or key-repeat while
    // holding Enter) can both read isProcessing as still false and fire two
    // concurrent requests for the same question.
    if ((!content && imagesForTurn.length === 0) || isProcessing || sendLockRef.current) return;
    if (imagesForTurn.length > 0) {
      let capability = visionCapability;
      if (!capability || capability.model !== migrateModel(modelOverride ?? activeModel)) {
        try {
          const capRes = await fetch(`/chat/vision-capability?model=${encodeURIComponent(migrateModel(modelOverride ?? activeModel))}`);
          if (capRes.ok) capability = await capRes.json();
        } catch {
          capability = null;
        }
      }
      if (visionBlocksSend(capability, imagesForTurn.length)) {
        setVisionWarning(S.imageModelCannotSee);
        return;
      }
    }
    sendLockRef.current = true;
    const modelForRequest = modelOverride ?? activeModel;
    // A turn with images and nothing typed. Retrying such a turn sends its stored placeholder.
    const imageOnly = imagesForTurn.length > 0 && (!content || Object.values(UI_STRINGS).some((s) => s.imageAttached === content));

    flushSync(() => {
      setInput("");
      if (fromComposer) setPendingImages([]);
    });
    if (textareaRef.current) textareaRef.current.style.height = "auto";

    const base = baseMessages ?? messages;
    rememberImagePreviews(imagesForTurn);
    const userMsg: Message = {
      id: Date.now().toString(),
      role: "user",
      content: content || S.imageAttached,
      images: persistImageMarkers(imagesForTurn),
    };
    const nextMessages = [...base, userMsg];
    setMessages(nextMessages);
    userScrolledRef.current = false;
    setShowScrollBtn(false);

    // If URL detected, fetch page content and inject as context
    let questionToSend = content;
    const urlMatch = content.match(/https?:\/\/[^\s]+/);
    if (urlMatch) {
      const url = urlMatch[0];
      setIsBrowsing(true);
      try {
        const browseRes = await fetch("/chat/browse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
        });
        if (browseRes.ok) {
          const data = await browseRes.json();
          if (data.text) {
            questionToSend = `[Nội dung trang ${url}:\n${data.text}]\n\n${content}`;
          } else {
            questionToSend = `[Không thể đọc được nội dung trang ${url} (trang không có văn bản trích xuất được). Hãy báo cho người dùng biết trang này không đọc được, đừng tìm kiếm trong tài liệu nội bộ để thay thế.]\n\n${content}`;
          }
        } else {
          // Common cause: the target site's bot-detection blocks the fetch (e.g.
          // Wikipedia 403s automated clients even with a browser User-Agent).
          // Falling through to send the raw pasted URL as a bare question used to
          // make Ciel search the knowledge base for "a document about this URL"
          // instead of reporting the real problem, tell it what actually happened.
          const errData = await browseRes.json().catch(() => ({} as { detail?: string }));
          const reason = errData.detail || "trang từ chối truy cập, có thể do trang chặn truy cập tự động";
          questionToSend = `[Không thể tải trang ${url}: ${reason}. Hãy báo cho người dùng biết lý do cụ thể này, đừng tìm kiếm trong tài liệu nội bộ để thay thế.]\n\n${content}`;
        }
      } catch {
        questionToSend = `[Không thể tải trang ${url} do lỗi kết nối. Hãy báo cho người dùng biết trang này không tải được, đừng tìm kiếm trong tài liệu nội bộ để thay thế.]\n\n${content}`;
      }
      setIsBrowsing(false);
      setBrowsePreview(null);
    }

    // Web search mode, call DuckDuckGo and inject results as context
    isWebSearchActiveRef.current = false;
    webSearchResultsRef.current = [];
    const hasWebIntent = /tìm trên web|trên web|duyệt web|tìm web|tìm trên mạng|trên mạng|tìm kiếm trên|search (the )?web|search online|look (it )?up online|find online|google (it|this)|搜索网络|网上搜|上网搜|搜一下|ウェブで|ネットで調べ|検索して/i.test(content);
    if (hasWebIntent || forceWeb) setWebSearchMode(true);
    if ((webSearchMode || hasWebIntent || forceWeb) && !urlMatch) {
      isWebSearchActiveRef.current = true;
      setIsProcessing(true);
      setProcessingStep("web-search");
      const shortQ = content.split(/[\n.。]/)[0].trim().slice(0, 50);
      setProcessingLabel(getContextualLabel("web-search", shortQ || content));
      setIsWebSearching(true);
      try {
        const buildSearchQuery = (text: string): string => {
          // Cut off at meta-instruction keywords that follow the real search intent
          const cutoffMatch = text.match(/\b(kẻ bảng|lịch trình chi tiết|vag gửi|vag|gửi cho|tìm trên web mà|xuất phát từ)\b/i);
          let q = cutoffMatch ? text.slice(0, cutoffMatch.index) : text;
          // Strip remaining meta-instruction phrases
          q = q
            .replace(/\btìm trên web\b/gi, "")
            .replace(/\bduyệt web\b/gi, "")
            .replace(/\btrên web\b/gi, "")
            .replace(/\bweb\b/gi, "")
            .replace(/\s{2,}/g, " ")
            .trim();
          // Prefer first line/sentence, fall back to full cleaned text
          const firstLine = q.split(/[\n.。]/)[0].trim();
          return (firstLine || q).slice(0, 80);
        };
        const searchQuery = buildSearchQuery(content);
        const searchRes = await fetch("/chat/web-search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: searchQuery }),
        });
        if (searchRes.ok) {
          const data = await searchRes.json();
          if (data.results && data.results.length > 0) {
            const results = data.results as { title: string; body: string; href: string }[];
            // Store as WebSource for display
            webSearchResultsRef.current = results.slice(0, 5).map((r) => {
              let domain = r.href;
              try { domain = new URL(r.href).hostname.replace(/^www\./, ""); } catch {}
              return { title: r.title, href: r.href, domain, snippet: r.body };
            });
            // Show domains in step indicator
            setReadingSources(webSearchResultsRef.current.map((s) => s.domain));
            const snippets = results
              .map((r, i) => `${i + 1}. ${r.title}\n${r.body}\nURL: ${r.href}`)
              .join("\n\n");
            const fullContents = (data.full_contents as { url: string; content: string }[] | undefined) || [];
            const fullSection = fullContents.length > 0
              ? "\n\n" + fullContents.map((f) => `Nội dung đầy đủ từ ${f.url}:\n${f.content}`).join("\n\n")
              : "";
            questionToSend = `[Kết quả tìm web cho "${content}":\n${snippets}${fullSection}]\n\n${content}`;
          }
        }
      } catch {
        // search failed, send without web context
      }
      setIsWebSearching(false);
    }

    setIsProcessing(true);
    setProcessingStep("embedding");
    setReadingSources([]);

    let chatId = activeChatId;
    if (!chatId) {
      chatId = Date.now().toString();
      const titleSource = content || S.imageAttached;
      const fallbackTitle = titleSource.length > 48 ? titleSource.slice(0, 48) + "…" : titleSource;
      const newChatEntry: Chat = { id: chatId, title: fallbackTitle, createdAt: Date.now(), messages: nextMessages };
      setChats((prev) => { const u = [newChatEntry, ...prev]; saveChatsToStorage(u, currentUser?.id); return u; });
      setActiveChatId(chatId);
      activeChatIdRef.current = chatId;

      // AI-generated title is the default; only keep the raw-question fallback
      // (already showing above) if the call errors out or times out.
      const titleChatId = chatId;
      if (content) fetch("/chat/title", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: content, lang: uiLang }),
      })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((data: { title?: string }) => {
          if (!data.title) return;
          setChats((prev) => {
            const u = prev.map((c) => (c.id === titleChatId && c.title === fallbackTitle ? { ...c, title: data.title! } : c));
            saveChatsToStorage(u, currentUser?.id);
            return u;
          });
        })
        .catch(() => {});
    } else {
      persistChat(chatId, nextMessages);
    }

    streamingChatIdRef.current = chatId;
    const aiId = (Date.now() + 1).toString();
    let finalSources: Source[] = [];
    let finalConfidence: number | null = null;

    // Update messages for the streaming chat, if user has navigated away, update chats store directly
    const updateStreamMsg = (updater: (prev: Message[]) => Message[]) => {
      const cid = streamingChatIdRef.current;
      if (!cid) return;
      setChats((prevChats) => {
        const chat = prevChats.find((c) => c.id === cid);
        if (!chat) return prevChats;
        const newMsgs = updater(chat.messages);
        const updated = prevChats.map((c) => c.id === cid ? { ...c, messages: newMsgs } : c);
        saveChatsToStorage(updated, currentUser?.id);
        return updated;
      });
      if (activeChatIdRef.current === cid) {
        setMessages(updater);
      }
    };

    try {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const res = await fetch("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          question: imageOnly ? S.imageOnlyQuestion : questionToSend,
          collections: chatScope.type === "selected" ? chatScope.collections : null,
          hybrid: hybridMode,
          model: migrateModel(modelForRequest),
          history: base.slice(-6).map((m) => ({ role: m.role, content: m.content })),
          chat_notes: (() => { const n = chats.find((c) => c.id === activeChatId)?.notes; return Array.isArray(n) ? n.join("\n") : (n as unknown as string) || ""; })(),
          api_key: getActiveApiKey(migrateModel(modelForRequest)),
          effort: effortMode,
          ...(imagesForTurn.length ? { images: payloadImages(imagesForTurn), image_only: imageOnly } : {}),
        }),
      });
      if (!res.ok) {
        let detail: unknown;
        try { detail = (await res.json())?.detail; } catch { detail = undefined; }
        const parsed = parseChatErrorDetail(detail);
        const message = parsed.code
          ? imageErrorText(parsed.code, IMAGE_ERROR_LABELS(S), S.imageSendFailed)
          : `HTTP ${res.status}`;
        const err = new Error(message) as Error & { imageError?: boolean; rateLimited?: boolean };
        err.imageError = !!parsed.code;
        err.rateLimited = res.status === 429;
        throw err;
      }

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const mapSrc = (s: { id: string | number; content: string; section?: string; similarity?: number; filename: string; document_id?: string; sensitivity?: Source["sensitivity"]; page?: number | null }, i: number): Source => ({
        id: `src-${Date.now()}-${i}`,
        number: Number(s.id) || i + 1,
        title: s.section ?? s.filename ?? `Source ${i + 1}`,
        type: (s.filename?.endsWith(".pdf") ? "pdf" : "doc") as Source["type"],
        excerpt: s.content,
        date: new Date().toISOString().slice(0, 10),
        confidence: Math.round((s.similarity ?? 0) * 100),
        documentId: s.document_id,
        filename: s.filename,
        sensitivity: s.sensitivity,
        page: s.page ?? undefined,
      });

      const handleLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data: ")) return;
        let ev: Record<string, unknown>;
        try { ev = JSON.parse(trimmed.slice(6)); } catch { return; }
        if (ev.type === "memory_saved") {
          const pid = Date.now().toString(36) + Math.random().toString(36).slice(2);
          setMemParticles((p) => [...p, pid]);
          setTimeout(() => setMemParticles((p) => p.filter((x) => x !== pid)), 1600);
          setTimeout(() => refreshMemories(), 200);
        } else if (ev.type === "step") {
          const s = ev.step as string;
          setProcessingStep(s);
          setProcessingLabel(getContextualLabel(s, content || S.imageOnlyQuestion));
        } else if (ev.type === "sources") {
          const srcs = ev.sources as Array<{ id: string; content: string; section?: string; similarity: number; filename: string }>;
          setReadingSources(srcs.map((s) => s.filename));
          finalSources = srcs.map(mapSrc);
        } else if (ev.type === "token") {
          const token = ev.token as string;
          setIsProcessing(false);
          setIsStreaming(true);
          updateStreamMsg((prev) => {
            const existing = prev.find((m) => m.id === aiId);
            const newContent = (existing?.content ?? "") + token;
            if (existing) return prev.map((m) => m.id === aiId ? { ...m, content: newContent, isStreaming: true } : m);
            return [...prev, { id: aiId, role: "assistant" as const, content: newContent, isStreaming: true }];
          });
        } else if (ev.type === "done") {
          if (ev.confidence !== undefined) {
            finalConfidence = ev.confidence as number | null;
          }
          // The finished answer, with its [N] marks checked against the documents, or a
          // message that was never streamed (nothing found, no such file).
          if (typeof ev.answer === "string" && ev.answer) {
            const checked = ev.answer;
            updateStreamMsg((prev) => prev.some((m) => m.id === aiId)
              ? prev.map((m) => m.id === aiId ? { ...m, content: checked } : m)
              : [...prev, { id: aiId, role: "assistant" as const, content: checked, isStreaming: true }]);
          }
          if (Array.isArray(ev.sources)) {
            finalSources = (ev.sources as Array<{ id: string; content: string; section?: string; similarity: number; filename: string }>).map(mapSrc);
          }
        }
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          lines.forEach(handleLine);
        }
        if (buffer.trim()) handleLine(buffer);
      } finally {
        reader.releaseLock();
      }

      // Finalize: mark streaming done, attach sources + web sources, fallback if empty
      const capturedWebSources = isWebSearchActiveRef.current && webSearchResultsRef.current.length > 0
        ? webSearchResultsRef.current
        : undefined;
      isWebSearchActiveRef.current = false;
      let finalContent = "";
      updateStreamMsg((prev) => {
        const existing = prev.find((m) => m.id === aiId);
        const content = existing?.content?.trim() ? tryConvertListToTable(existing.content, S.tableColItem, S.tableColContent) : S.noAnswerReturned;
        finalContent = content;
        // Only worth suggesting web search when we didn't already use it this turn.
        // Two independent signals, since neither alone covers every case: a low
        // confidence score catches weak/scattered retrieval, but a well-ranked chunk
        // that's simply off-topic for this specific question still yields a
        // confident-looking score even though the model ends up saying it doesn't
        // know, so also check whether the answer itself admits that in its own words.
        const _noInfoPattern = /không (có|tìm thấy) (tài liệu|thông tin)|chưa có (tài liệu|thông tin)|không đề cập|no relevant information|no (internal )?document|don'?t have (information|data)|not (mentioned|available|found) in the document/i;
        const suggestWebSearch = !capturedWebSources && imagesForTurn.length === 0 && ((finalConfidence !== null && finalConfidence < 0.55) || _noInfoPattern.test(content));
        const finalMsg: Message = { id: aiId, role: "assistant", content, sources: capturedWebSources ? [] : finalSources, webSources: capturedWebSources, confidence: finalConfidence, isStreaming: false, suggestWebSearch, model: migrateModel(modelForRequest) };
        return existing
          ? prev.map((m) => m.id === aiId ? finalMsg : m)
          : [...prev, finalMsg];
      });
      // Fire-and-forget: fetch follow-up suggestions, attach to message when ready
      (async () => {
        try {
          const r = await fetch("/chat/follow-ups", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              question: content,
              answer: finalContent.slice(0, 800),
              source_filenames: finalSources.slice(0, 3).map((s) => s.filename || s.title),
              model: migrateModel(modelForRequest),
              api_key: getActiveApiKey(migrateModel(modelForRequest)),
            }),
          });
          if (!r.ok) return;
          const data = await r.json();
          const sugg: string[] = Array.isArray(data?.suggestions) ? data.suggestions : [];
          if (!sugg.length) return;
          updateStreamMsg((prev) =>
            prev.map((m) => (m.id === aiId ? { ...m, followUps: sugg } : m))
          );
        } catch {}
      })();
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        updateStreamMsg((prev) => {
          const existing = prev.find((m) => m.id === aiId);
          const stoppedNote = `\n\n_${S.generationStopped}_`;
          // The sources of a stopped answer were never checked, so only the cited ones are kept.
          const cited = finalSources.filter((x) => existing?.content.includes(`[${x.number}]`));
          if (!existing) {
            const stoppedMsg: Message = {
              id: aiId,
              role: "assistant",
              content: `_${S.generationStoppedEmpty}_`,
            };
            return [...prev, stoppedMsg];
          }
          return prev.map((m) =>
            m.id === aiId
              ? { ...m, isStreaming: false, sources: cited, content: (m.content || "") + stoppedNote }
              : m
          );
        });
      } else {
        const imageFailed = err instanceof Error && (err as Error & { imageError?: boolean }).imageError;
        const errMsg: Message = {
          id: aiId,
          role: "assistant",
          content: imageFailed && err instanceof Error
            ? err.message
            : (err as { rateLimited?: boolean }).rateLimited ? S.rateLimited : S.chatFailed,
        };
        if (imageFailed && err instanceof Error) setImageError(err.message);
        updateStreamMsg((prev) => [...prev, errMsg]);
      }
    } finally {
      setIsProcessing(false);
      setIsStreaming(false);
      setReadingSources([]);
      streamingChatIdRef.current = null;
      sendLockRef.current = false;
    }
  };

  const editMessage = (msgId: string, newContent: string) => {
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx === -1) return;
    // Drop the edited message and everything after it, sendMessage re-appends
    // the edited question as a fresh turn and streams a new answer for it.
    const truncated = messages.slice(0, idx);
    const original = messages[idx];
    const drafts = draftsFromMarkers(original.images);
    if (original.images?.length && drafts.length !== original.images.length) {
      addToast(S.imageAttachedReload, "error");
      return;
    }
    sendMessage(newContent, undefined, undefined, truncated, drafts);
  };

  const loadChat = (chat: Chat) => {
    const latest = chatsRef.current.find((c) => c.id === chat.id) ?? chat;
    setActiveChatId(latest.id);
    activeChatIdRef.current = latest.id;
    setMessages(latest.messages);
    setActiveSource(null);
    setActiveSourceId(null);
    userScrolledRef.current = false;
    setShowScrollBtn(false);
    setSidebarOpen(false);
  };

  const newChat = () => {
    setMessages([]);
    setActiveChatId(null);
    activeChatIdRef.current = null;
    setActiveSource(null);
    setActiveSourceId(null);
    setInput("");
    userScrolledRef.current = false;
    setShowScrollBtn(false);
    setSidebarOpen(false);
    // Don't abort ongoing stream, let it complete in background chat
  };

  const deleteChat = (chatId: string) => {
    setChats((prev) => {
      const updated = prev.filter((c) => c.id !== chatId);
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
    if (activeChatId === chatId) newChat();
  };

  const deleteChats = (chatIds: Set<string>) => {
    setChats((prev) => {
      const updated = prev.filter((c) => !chatIds.has(c.id));
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
    if (activeChatId && chatIds.has(activeChatId)) newChat();
  };

  const handleConfirmClearData = async () => {
    if (!clearDataPassword.trim() || clearDataVerifying) return;
    setClearDataVerifying(true);
    setClearDataError("");
    try {
      const res = await fetch("/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: clearDataPassword }),
      });
      if (!res.ok) {
        setClearDataError(S.clearDataWrongPassword);
        setClearDataVerifying(false);
        return;
      }
      localStorage.clear();
      window.location.reload();
    } catch {
      setClearDataError(S.clearDataWrongPassword);
      setClearDataVerifying(false);
    }
  };

  // Opens the password-confirm modal; `action` runs only after the current admin's
  // password is re-verified. Used for every destructive KB action (folder, folder
  // group, or single document delete) instead of wiring each one separately.
  const requestKbDelete = (action: () => void | Promise<void>) => {
    setKbDeleteAction(() => action);
    setKbDeletePassword("");
    setKbDeleteError("");
  };

  const handleConfirmKbDelete = async () => {
    if (!kbDeletePassword.trim() || kbDeleteVerifying || !kbDeleteAction) return;
    setKbDeleteVerifying(true);
    setKbDeleteError("");
    try {
      const res = await fetch("/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: kbDeletePassword }),
      });
      if (!res.ok) {
        setKbDeleteError(S.clearDataWrongPassword);
        setKbDeleteVerifying(false);
        return;
      }
      await kbDeleteAction();
      setKbDeleteAction(null);
    } catch {
      setKbDeleteError(S.clearDataWrongPassword);
    } finally {
      setKbDeleteVerifying(false);
    }
  };

  const loadRenameRequests = async () => {
    setRenameRequestsLoading(true);
    try {
      const res = await fetch("/ingest/rename-requests");
      if (res.ok) setRenameRequests(await res.json());
    } catch { /* noop */ }
    setRenameRequestsLoading(false);
  };

  const submitRenameRequest = async () => {
    if (!renameRequestTarget || !renameRequestNewName.trim() || renameRequestSubmitting) return;
    setRenameRequestSubmitting(true);
    try {
      const res = await fetch("/ingest/rename-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collection: renameRequestTarget.name, new_name: renameRequestNewName.trim() }),
      });
      if (res.ok) {
        addToast(S.requestSentRename(renameRequestTarget.displayName), "success");
        setRenameRequestTarget(null);
        setRenameRequestNewName("");
      } else {
        addToast(S.requestFailed, "error");
      }
    } catch {
      addToast(S.requestFailed, "error");
    } finally {
      setRenameRequestSubmitting(false);
    }
  };

  const submitDeleteRequest = async (collection: string, documentId: string | null, filename: string | null) => {
    try {
      const res = await fetch("/ingest/delete-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collection, document_id: documentId, filename }),
      });
      if (res.ok) {
        addToast(S.requestSentDelete(filename || collection.split("/").pop() || ""), "success");
      } else {
        addToast(S.requestFailed, "error");
      }
    } catch {
      addToast(S.requestFailed, "error");
    }
  };

  const approveKbRequestAction = async (id: string) => {
    const res = await fetch(`/ingest/rename-requests/${id}/approve`, { method: "POST" });
    if (res.ok) {
      addToast(S.requestApproved, "success");
      await Promise.all([loadRenameRequests(), fetchCollections(), loadKbDocs()]);
    } else {
      addToast(S.requestApproveFailed, "error");
    }
  };

  const rejectKbRequestAction = async () => {
    if (!rejectingRequestId || !rejectReason.trim()) return;
    const res = await fetch(`/ingest/rename-requests/${rejectingRequestId}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: rejectReason.trim() }),
    });
    if (res.ok) {
      addToast(S.requestRejected, "success");
      setRejectingRequestId(null);
      setRejectReason("");
      await Promise.all([loadRenameRequests(), fetchCollections(), loadKbDocs()]);
    } else {
      addToast(S.requestRejectFailed, "error");
    }
  };

  const exportActiveChat = (format: "txt" | "md" | "docx" | "json") => {
    const chat = chats.find((c) => c.id === activeChatId);
    if (!chat) return;
    const title = chat.title || "chat";
    const date = new Date(chat.createdAt).toISOString().slice(0, 19).replace("T", " ");
    const now = new Date().toISOString().slice(0, 19).replace("T", " ");
    const safeTitle = title.replace(/[^\w\d\-_. ]/g, "").slice(0, 60).trim() || "chat";

    let blob: Blob;
    if (format === "json") {
      const data = {
        title,
        created: date,
        exported: now,
        messages: chat.messages.map((m) => ({
          role: m.role,
          content: m.content,
          sources: formatSourceLines(m),
        })),
      };
      blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    } else if (format === "docx") {
      blob = buildDocx(title, chat.messages.map((m) => ({ role: m.role, content: m.content, sourceLines: formatSourceLines(m) })), { you: S.exportYou, sources: S.exportSources });
    } else if (format === "txt") {
      const lines: string[] = [title, `Exported: ${now}`, `Created: ${date}`, ""];
      for (const m of chat.messages) {
        lines.push(m.role === "user" ? `${S.exportYou}:` : "Ciel:", m.content.trim(), "");
        const srcLines = formatSourceLines(m);
        if (srcLines.length) {
          lines.push(`${S.exportSources}: ` + srcLines.join(", "), "");
        }
      }
      blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    } else {
      const lines: string[] = [`# ${title}`, "", `_Exported: ${now}_`, `_Created: ${date}_`, ""];
      for (const m of chat.messages) {
        const speaker = m.role === "user" ? `**${S.exportYou}**` : "**Ciel**";
        lines.push(`${speaker}:`, "", m.content.trim(), "");
        const srcLines = formatSourceLines(m);
        if (srcLines.length) {
          lines.push(`_${S.exportSources}:_`);
          for (const s of srcLines) lines.push(`- ${s}`);
          lines.push("");
        }
        lines.push("---", "");
      }
      blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeTitle}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    addToast(S.exportedToast(`${safeTitle}.${format}`), "success");
    setExportMenuOpen(false);
  };

  const togglePinChat = (chatId: string) => {
    setChats((prev) => {
      const updated = prev.map((c) => c.id === chatId ? { ...c, pinned: !c.pinned } : c);
      saveChatsToStorage(updated, currentUser?.id);
      return updated;
    });
  };

  const handleSourceClick = (source: Source) => {
    if (activeSourceId === source.id) {
      setActiveSource(null);
      setActiveSourceId(null);
    } else {
      setActiveSource(source);
      setActiveSourceId(source.id);
    }
  };

  const isEmpty = messages.length === 0 && !isProcessing;

  return (
    <div className="app-shell">
      {sidebarOpen && (
        <button type="button" className="sidebar-backdrop" aria-label={S.closeSidebar} onClick={() => setSidebarOpen(false)} />
      )}
      <aside className="app-sidebar" data-open={sidebarOpen ? "true" : "false"}>
        {/* Sidebar top */}
        <div className="px-3 pt-4 pb-2">
          <div className="flex items-center justify-between px-2 mb-3">
            <Logo />
            <div className="flex items-center gap-1">
              <button
                onClick={() => { setShowSearch((s) => !s); setSearchQuery(""); }}
                className="ui-icon-btn w-6 h-6"
                aria-label={S.searchChatsBtn}
                title={S.searchChatsBtn}
                style={{ color: showSearch ? "#93c5fd" : "#86868B", background: showSearch ? "rgba(59,130,246,0.1)" : "transparent" }}
              >
                <Search size={13} />
              </button>
              <button
                onClick={() => { setChatSelectMode((s) => !s); setSelectedChatIds(new Set()); }}
                className="w-6 h-6 flex items-center justify-center rounded-md transition-colors duration-150"
                style={{ color: chatSelectMode ? "#93c5fd" : "#86868B", background: chatSelectMode ? "rgba(59,130,246,0.1)" : "transparent" }}
                title={S.selectChats} aria-label={S.selectChats}
              >
                <ListChecks size={13} />
              </button>
            </div>
          </div>
          {showSearch && (
            <div className="px-2 mb-2">
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape") { setShowSearch(false); setSearchQuery(""); } }}
                placeholder={S.searchChats}
                className="w-full px-2.5 py-1.5 rounded-lg text-[11px] outline-none"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#c7c7cc" }}
              />
            </div>
          )}
          {/* New Chat */}
          <button
            onClick={newChat}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-[12px] font-medium transition-opacity duration-200"
            style={{
              border: "1px solid rgba(255,255,255,0.08)",
              color: "#86868B",
            }}
           
           
          >
            <Plus size={12} />
            {S.newChat}
          </button>
        </div>

        {chatSelectMode && selectedChatIds.size > 0 && (
          <div className="mx-3 mb-2 px-2.5 py-2 rounded-lg flex items-center justify-between" style={{ background: "rgba(59,130,246,0.08)", border: "1px solid rgba(59,130,246,0.15)" }}>
            <span className="text-[11px]" style={{ color: "#93c5fd" }}>{S.selectedCount(selectedChatIds.size)}</span>
            <div className="flex items-center gap-2">
              <button onClick={() => setSelectedChatIds(new Set())} className="text-[11px] px-2 py-1 rounded-lg" style={{ color: "#86868B" }}>
                {S.clearSelection}
              </button>
              <button
                onClick={() => setBulkDeletingChats(true)}
                className="text-[11px] px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
                style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
              >
                <Trash2 size={11} />
                {S.deleteSelected}
              </button>
            </div>
          </div>
        )}

        {/* History */}
        <div className="flex-1 overflow-y-auto px-3 py-2 scrollbar-hide">
          {chats.length === 0 && !chatsSynced ? (
            <div className="flex flex-col gap-1.5 px-1">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="h-9 rounded-lg animate-pulse" style={{ background: "rgba(28,28,30,0.5)", border: "1px solid rgba(255,255,255,0.05)" }} />
              ))}
            </div>
          ) : chats.length === 0 ? (
            <p className="text-center text-[11px] py-4" style={{ color: "var(--muted-foreground)" }}>{S.noChatsYet}</p>
          ) : (
            (["pinned", "today", "week", "older"] as const).map((group) => {
              const sq = searchQuery.trim().toLowerCase();
              const items = chats
                .filter((c) => group === "pinned" ? c.pinned : !c.pinned && chatGroup(c.createdAt) === group)
                .filter((c) => {
                  if (!sq) return true;
                  if (c.title.toLowerCase().includes(sq)) return true;
                  return c.messages.some((m) => m.content.toLowerCase().includes(sq));
                });
              if (items.length === 0) return null;
              const label = group === "pinned" ? S.pinned : group === "today" ? S.today : group === "week" ? S.thisWeek : S.older;
              return (
                <div key={group} className="mb-4">
                  <p className="text-[10px] font-medium uppercase tracking-widest px-2 mb-1.5"
                    style={{ color: group === "pinned" ? "rgba(251,191,36,0.6)" : "rgba(134,134,139,0.5)" }}>{label}</p>
                  {items.map((chat) => (
                    <div key={chat.id} className="group relative mb-0.5 flex items-center gap-1.5">
                      {chatSelectMode && (
                        <input
                          type="checkbox"
                          checked={selectedChatIds.has(chat.id)}
                          onChange={() => setSelectedChatIds((prev) => {
                            const next = new Set(prev);
                            next.has(chat.id) ? next.delete(chat.id) : next.add(chat.id);
                            return next;
                          })}
                          className="shrink-0 ml-1"
                          style={{ accentColor: "#3B82F6" }}
                        />
                      )}
                      <button
                        onClick={() => {
                          if (chatSelectMode) {
                            setSelectedChatIds((prev) => {
                              const next = new Set(prev);
                              next.has(chat.id) ? next.delete(chat.id) : next.add(chat.id);
                              return next;
                            });
                          } else {
                            loadChat(chat);
                          }
                        }}
                        className="flex-1 min-w-0 text-left px-2.5 py-2 rounded-lg transition-opacity duration-150"
                        style={{
                          paddingRight: chatSelectMode ? 10 : 48,
                          background: activeChatId === chat.id ? "rgba(59,130,246,0.1)" : "transparent",
                          border: activeChatId === chat.id ? "1px solid rgba(59,130,246,0.15)" : "1px solid transparent",
                        }}
                      >
                        <p className="text-[12px] font-medium flex items-center gap-1.5" title={chat.title}
                          style={{ color: activeChatId === chat.id ? "#93c5fd" : "#d1d1d6" }}>
                          {chat.pinned && <span style={{ color: "#fbbf24", fontSize: 9 }}>★</span>}
                          <span className="truncate min-w-0">{chat.title}</span>
                        </p>
                      </button>
                      {!chatSelectMode && (
                        <>
                          <button
                            onClick={(e) => { e.stopPropagation(); togglePinChat(chat.id); }}
                            className={`absolute right-6 top-1/2 -translate-y-1/2 ${chat.pinned ? "opacity-100" : "opacity-0 group-hover:opacity-100"} transition-opacity p-1 rounded`}
                            style={{ color: chat.pinned ? "#fbbf24" : "#86868B" }}
                            title={chat.pinned ? S.unpinChat : S.pinChat} aria-label={chat.pinned ? S.unpinChat : S.pinChat}
                          >
                            <span style={{ fontSize: 11 }}>★</span>
                          </button>
                          <button
                              onClick={(e) => { e.stopPropagation(); setDeletingChatId(chat.id); }}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded"
                              style={{ color: "#ef4444" }}
                              title={S.deleteChat} aria-label={S.deleteChat}
                            >
                              <X size={11} />
                            </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              );
            })
          )}
        </div>

        {/* Knowledge Base */}
        <div ref={kbSectionRef} className="flex flex-col min-h-0 flex-1 overflow-hidden" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>

          {/* KB header */}
          <div className="flex items-center justify-between px-3 pt-3 pb-1.5 shrink-0 gap-2">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest shrink-0" style={{ color: "rgba(134,134,139,0.9)" }}>
              <Database size={10} />
              {S.knowledgeBase}
              {kbDocs.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold" style={{ background: "rgba(59,130,246,0.15)", color: "#93c5fd" }}>
                  {kbDocs.length}
                </span>
              )}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => { setRenameRequestsOpen(true); loadRenameRequests(); }}
                className="p-1 rounded opacity-50 hover:opacity-100 transition-opacity relative"
                title={S.renameRequests} aria-label={S.renameRequests}
              >
                <Inbox size={10} style={{ color: "#86868B" }} />
                {renameRequests.filter((r) => r.status === "pending").length > 0 && (
                  <span
                    className="absolute -top-1 -right-1 rounded-full flex items-center justify-center text-[8px] font-bold"
                    style={{ width: 12, height: 12, background: "#f59e0b", color: "#1c1c1e" }}
                  >
                    {renameRequests.filter((r) => r.status === "pending").length}
                  </span>
                )}
              </button>
              <button onClick={() => { setAddingFolder(true); setNewFolderName(""); }} className="p-1 rounded opacity-50 hover:opacity-100 transition-opacity" title={S.newFolder} aria-label={S.newFolder}>
                <Plus size={10} style={{ color: "#86868B" }} />
              </button>
              <button onClick={() => { loadKbDocs(); fetchCollections(); }} className="p-1 rounded opacity-40 hover:opacity-100 transition-opacity" title={S.refreshKb} aria-label={S.refreshKb}>
                <RefreshCw size={10} style={{ color: "#86868B" }} className={kbLoading ? "animate-spin" : ""} />
              </button>
            </div>
          </div>

          {/* Folder accordion */}
          <div className="overflow-y-auto scrollbar-hide flex-1 px-2 pb-1">
            {kbLoading ? (
              <div className="flex flex-col gap-1.5 px-1 py-1">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="h-7 rounded-lg animate-pulse" style={{ background: "rgba(28,28,30,0.5)", border: "1px solid rgba(255,255,255,0.05)" }} />
                ))}
              </div>
            ) : Object.keys(folderMap).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-5 gap-1">
                <Database size={18} style={{ color: "rgba(134,134,139,0.2)" }} />
                <p className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{S.noFiles}</p>
              </div>
            ) : folderGroups.map((entry) => {
                if (entry.kind === "flat") {
                  return renderFolderRow(entry.name, entry.name, entry.files);
                }
                const isGroupExpanded = expandedFolders.has(entry.name);
                return (
                  <div key={entry.name} className="mb-0.5">
                    <div
                      className="group/folder flex items-center gap-1.5 px-2 py-1.5 rounded-lg"
                    >
                      <button
                        onClick={() => setExpandedFolders((prev) => {
                          const next = new Set(prev);
                          next.has(entry.name) ? next.delete(entry.name) : next.add(entry.name);
                          return next;
                        })}
                        className="flex-shrink-0"
                        style={{ color: "#4a9eff" }}
                      >
                        {isGroupExpanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                      </button>
                      <FolderOpen size={11} style={{ color: "#8b8b93", flexShrink: 0 }} />
                      {renamingFolder === entry.name ? (
                        <input
                          autoFocus
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onFocus={(e) => e.target.select()}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === "Enter") {
                              const v = renameValue.trim();
                              setRenamingFolder(null);
                              if (v && v !== entry.name) renameFolderGroup(entry.name, v, entry.children.map((c) => c.fullName));
                            }
                            if (e.key === "Escape") setRenamingFolder(null);
                          }}
                          onBlur={() => setRenamingFolder(null)}
                          onClick={(e) => e.stopPropagation()}
                          className="flex-1 text-[11px] bg-transparent outline-none"
                          style={{ border: "0.5px solid rgba(59,130,246,0.4)", borderRadius: 4, padding: "1px 4px", color: "#d1d1d6" }}
                        />
                      ) : (
                        <span className="flex-1 text-left text-[11px] font-semibold truncate" style={{ color: "#d1d1d6" }}>
                          {entry.name}
                        </span>
                      )}
                      <span className="text-[9px] flex-shrink-0" style={{ color: "var(--muted-foreground)" }}>{entry.totalCount}</span>
                      {confirmingDelete === entry.name ? (
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <span className="text-[9px]" style={{ color: "#f87171" }}>{S.deleteFolderGroupConfirm}</span>
                          <button
                            onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); requestKbDelete(() => deleteFolderGroup(entry.children.map((c) => c.fullName))); }}
                            className="px-1.5 py-0.5 rounded text-[9px] font-medium"
                            style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
                          >
                            {S.yes}
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); }}
                            className="px-1.5 py-0.5 rounded text-[9px]"
                            style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}
                          >
                            {S.no}
                          </button>
                        </div>
                      ) : (
                        <>
                        {canRenameFolders && (
                          <button
                            onClick={(e) => { e.stopPropagation(); setRenamingFolder(entry.name); setRenameValue(entry.name); }}
                            className="p-0.5 rounded opacity-0 group-hover/folder:opacity-100 flex-shrink-0"
                            style={{ color: "#86868B" }}
                            title={S.renameEntireFolder} aria-label={S.renameEntireFolder}
                           
                           
                          >
                            <Pencil size={9} />
                          </button>
                        )}
                        {currentUser?.role === "admin" && (
                          <button
                            onClick={(e) => { e.stopPropagation(); setConfirmingDelete(entry.name); }}
                            className="p-0.5 rounded opacity-0 group-hover/folder:opacity-100 flex-shrink-0"
                            style={{ color: "#86868B" }}
                            title={S.deleteEntireFolder} aria-label={S.deleteEntireFolder}
                           
                           
                          >
                            <Trash2 size={9} />
                          </button>
                        )}
                        </>
                      )}
                    </div>
                    {isGroupExpanded && entry.children.map((child) => renderFolderRow(child.fullName, child.label, child.files, true))}
                  </div>
                );
              })
            }
          </div>
        </div>

        {/* Upload jobs */}
        {uploadJobs.length > 0 && (
          <div className="max-h-[140px] overflow-y-auto scrollbar-hide shrink-0"
            style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}>
            {uploadJobs.slice(-4).reverse().map((j) => <JobBadge key={j.jobId} job={j} uiLang={uiLang} onCancel={() => cancelJob(j.jobId)} />)}
          </div>
        )}

        {/* Upload buttons */}
        <div className="shrink-0" style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}>
          <SyncPanel
            onToast={addToast}
            lang={uiLang}
            targetCollection={kbFilter || "default"}
            collections={Object.entries(folderMap)
              .filter(([name]) => name !== "default")
              .map(([name, docs]) => ({ name, doc_count: docs.length }))
              .sort((a, b) => a.name.localeCompare(b.name))}
            onUploaded={(job) => {
              setUploadJobs((prev) => [job, ...prev]);
              pollJob(job.jobId, job.filename);
              loadKbDocs();
              fetchCollections();
            }}
          />
        </div>

      </aside>

      {/* ── Main ── */}
      <div className="flex-1 flex flex-col h-full min-w-0">
        {/* Header */}
        <header
          className="shrink-0 flex items-center justify-between gap-2 px-3 md:px-6 h-14"
          style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
        >
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <button
              type="button"
              className="mobile-nav-btn ui-icon-btn w-8 h-8"
              aria-label={S.openSidebar}
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={16} />
            </button>
            <div
              className="flex items-center p-0.5"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid var(--border)", borderRadius: "var(--radius-control)" }}
            >
              <button
                onClick={() => setMode("chat")}
                className="flex items-center gap-1 px-2 md:px-3 py-1 text-[11px] font-medium whitespace-nowrap"
                style={{
                  background: mode === "chat" ? "var(--secondary)" : "transparent",
                  color: mode === "chat" ? "var(--foreground)" : "var(--muted-foreground)",
                  borderRadius: "var(--radius-control)",
                }}
              >
                <MessageSquare size={12} /> {S.chatModeLabel}
              </button>
              <button
                onClick={() => setMode("translate")}
                className="flex items-center gap-1 px-2 md:px-3 py-1 text-[11px] font-medium whitespace-nowrap"
                style={{
                  background: mode === "translate" ? "var(--secondary)" : "transparent",
                  color: mode === "translate" ? "var(--foreground)" : "var(--muted-foreground)",
                  borderRadius: "var(--radius-control)",
                }}
              >
                <Languages size={12} /> {S.translateModeLabel}
              </button>
            </div>
            {mode === "chat" && activeChat && (
              <>
                <span className="max-md:hidden" style={{ color: "rgba(255,255,255,0.15)" }}>/</span>
                <span className="text-[13px] truncate max-w-[220px] max-md:hidden" style={{ color: "#86868B" }}>
                  {activeChat.title}
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2 md:gap-2.5 min-w-0">
            {activeChatId && messages.length > 0 && (
              <div className="relative" ref={exportMenuRef}>
                <button
                  onClick={() => setExportMenuOpen((o) => !o)}
                  title={S.exportTitle}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-opacity"
                  style={{ border: "1px solid rgba(255,255,255,0.1)", color: "#86868B" }}
                 
                 
                >
                  <Upload size={12} style={{ transform: "rotate(180deg)" }} />
                  <span className="max-md:hidden">{S.exportBtn}</span>
                  <ChevronDown size={10} />
                </button>
                {exportMenuOpen && (
                  <div
                    className="absolute right-0 top-full mt-1.5 rounded-xl overflow-hidden z-50 py-1"
                    style={{ minWidth: 150, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
                  >
                    {([
                      { fmt: "txt", label: S.exportFormatTxt, ext: ".txt" },
                      { fmt: "md", label: S.exportFormatMd, ext: ".md" },
                      { fmt: "docx", label: S.exportFormatDocx, ext: ".docx" },
                      { fmt: "json", label: S.exportFormatJson, ext: ".json" },
                    ] as const).map((opt) => (
                      <button
                        key={opt.fmt}
                        onClick={() => exportActiveChat(opt.fmt)}
                        className="ui-menu-item w-full flex items-center justify-between px-3 py-2 text-[11px] text-left"
                        style={{ color: "#c7c7cc" }}
                      >
                        <span>{opt.label}</span>
                        <span className="text-[10px] font-mono" style={{ color: "var(--muted-foreground)" }}>{opt.ext}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {/* Model switcher */}
            <div className="relative" ref={modelMenuRef}>
              <button
                onClick={() => { setModelMenuOpen((o) => !o); setModelSettingsOpen(false); }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-opacity"
                style={{
                  border: "1px solid rgba(255,255,255,0.1)",
                  color: "#86868B",
                  background: modelMenuOpen ? "rgba(255,255,255,0.06)" : "transparent",
                }}
              >
                <Cpu size={11} className="shrink-0" />
                <span className={`truncate max-w-[76px] md:max-w-none ${activeChatId && messages.length > 0 ? "max-md:hidden" : ""}`}>
                  {MODELS.find((m) => m.id === activeModel)?.label
                    ?? orModels.find((m) => m.id === activeModel)?.label
                    ?? (activeModel.includes("/") ? activeModel.split("/")[1].replace(/:free$/, "").split("-").slice(0,3).join(" ") : activeModel)}
                </span>
                <ChevronDown size={10} />
              </button>
              {modelMenuOpen && (
                <div
                  className="absolute right-0 top-full mt-1.5 rounded-xl overflow-hidden z-50 flex flex-col"
                  style={{ width: 230, maxHeight: "380px", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
                >
                  <div className="overflow-y-auto flex-1 scrollbar-hide">
                    {modelMenuView === "providers" && (
                      <div className="px-1 py-1.5">
                        <div className="px-3 py-2">
                          <p className="text-[9px] font-semibold tracking-wider uppercase" style={{ color: "var(--muted-foreground)" }}>{S.selectApiProvider}</p>
                        </div>
                        {[
                          { id: "ollama",     label: "Local · Ollama" },
                          { id: "groq",       label: "Cloud · Groq" },
                          { id: "cerebras",   label: "Cloud · Cerebras" },
                          { id: "openai",     label: "Cloud · OpenAI" },
                          { id: "gemini",     label: "Cloud · Gemini" },
                          { id: "openrouter", label: "Cloud · OpenRouter" },
                          { id: "anthropic",  label: "Cloud · Anthropic" },
                        ].map((prov) => {
                          const isCurrent = getProviderOfModel(activeModel) === prov.id;
                          const localKeyMap: Record<string, string> = {
                            groq: apiKeyGroq, openai: apiKeyOpenAI, gemini: apiKeyGemini,
                            openrouter: apiKeyOpenRouter, cerebras: apiKeyCerebras, anthropic: apiKeyAnthropic,
                          };
                          const hasLocalKey = !!localKeyMap[prov.id];
                          const hasServerKey = !!serverProviders[prov.id];
                          return (
                            <button
                              key={prov.id}
                              onClick={() => setModelMenuView(prov.id as any)}
                              className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[11px] font-medium transition-colors text-left"
                              style={{
                                background: isCurrent ? "rgba(59,130,246,0.12)" : "transparent",
                                color: isCurrent ? "#93c5fd" : "#c7c7cc",
                              }}
                             
                             
                            >
                              <span>{prov.label}</span>
                              <div className="flex items-center gap-1.5">
                                {hasServerKey && !hasLocalKey && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: "rgba(16,185,129,0.15)", color: "#34d399", border: "1px solid rgba(16,185,129,0.25)" }}>{S.viaEnv}</span>
                                )}
                                {hasLocalKey && (
                                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#10b981" }} />
                                )}
                                <ChevronRight size={10} style={{ opacity: 0.5 }} />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {modelMenuView === "ollama" && (
                      <div className="px-1 py-1.5">
                        <div className="px-3 py-2 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)", marginBottom: 4 }}>
                          <button onClick={() => setModelMenuView("providers")} className="text-[9px] transition-colors" style={{ color: "rgba(134,134,139,0.6)" }}>{S.back}</button>
                          <span className="text-[9px] font-semibold uppercase" style={{ color: "var(--muted-foreground)" }}>Ollama</span>
                        </div>
                        {LOCAL_MODELS.map((m) => {
                          const notInstalled = ollamaModels.length > 0 && !ollamaModels.some((n) => n === m.id || n.startsWith(m.id.split(":")[0]));
                          return (
                            <button
                              key={m.id}
                              onClick={() => { setActiveModel(m.id); localStorage.setItem("chatrag_model", m.id); setModelMenuOpen(false); }}
                              className="ui-menu-item w-full flex items-center justify-between px-3 py-2 text-[11px] text-left"
                              style={{
                                background: activeModel === m.id ? "rgba(59,130,246,0.12)" : "transparent",
                                color: activeModel === m.id ? "#93c5fd" : "#c7c7cc",
                              }}
                             
                             
                            >
                              <span className="font-medium">{m.label}</span>
                              {notInstalled
                                ? <span className="text-[9px] px-1 py-0.5 rounded" style={{ background: "rgba(248,113,113,0.12)", color: "#f87171", border: "1px solid rgba(248,113,113,0.25)" }}>{S.notInstalledLabel}</span>
                                : <span className="text-[10px]" style={{ color: m.id === "gemma3:12b" ? "#f87171" : "rgba(134,134,139,0.6)" }}>{m.note}</span>
                              }
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {modelMenuView !== "providers" && modelMenuView !== "ollama" && (() => {
                      const info = getProviderKeyInfo(modelMenuView);
                      if (!info) return null;
                      const hasKey = !!info.key.trim();
                      const hasServerKey = !!serverProviders[modelMenuView];
                      const isEditing = editingProviderKey === modelMenuView || (!hasKey && !hasServerKey);

                      if (isEditing) {
                        return (
                          <div className="px-3 py-3" onMouseDown={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-between mb-2">
                              <button onClick={() => setModelMenuView("providers")} className="text-[9px] transition-colors" style={{ color: "rgba(134,134,139,0.6)" }}>{S.back}</button>
                              <span className="text-[9px] font-semibold uppercase" style={{ color: "var(--muted-foreground)" }}>{info.label} Key</span>
                            </div>
                            <p className="text-[10px] mb-1.5" style={{ color: "rgba(134,134,139,0.7)" }}>{S.enterApiKeyFor(info.label)}</p>
                            <div className="relative mb-2">
                              <input
                                type={showApiKey ? "text" : "password"}
                                value={info.key}
                                onChange={(e) => {
                                  info.setKey(e.target.value);
                                  localStorage.setItem(info.localKey, e.target.value);
                                  // Sync legacy chatrag_api_key for backward compatibility if it's groq
                                  if (modelMenuView === "groq") {
                                    localStorage.setItem("chatrag_api_key", e.target.value);
                                    setApiKey(e.target.value);
                                  }
                                }}
                                className="w-full text-[10px] rounded-lg px-2.5 py-1.5 pr-7 outline-none"
                                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#c7c7cc" }}
                                placeholder={info.placeholder}
                              />
                              <button
                                onMouseDown={(e) => { e.stopPropagation(); setShowApiKey((s) => !s); }}
                                className="absolute right-1.5 top-1/2 -translate-y-1/2"
                                style={{ color: "#86868B" }}
                              >
                                {showApiKey ? <EyeOff size={11} /> : <Eye size={11} />}
                              </button>
                            </div>
                            <button
                              onClick={() => {
                                if (info.key.trim()) {
                                  setEditingProviderKey(null);
                                } else {
                                  addToast(S.pleaseEnterApiKey, "error");
                                }
                              }}
                              className="w-full py-1.5 rounded-lg text-[10px] font-semibold transition-opacity"
                              style={{
                                background: info.key.trim() ? "var(--primary)" : "rgba(255,255,255,0.04)",
                                color: info.key.trim() ? "#fff" : "rgba(134,134,139,0.4)",
                                cursor: info.key.trim() ? "pointer" : "not-allowed",
                              }}
                            >
                              {S.saveAndContinue}
                            </button>
                            <p className="text-[9px] mt-2 text-center" style={{ color: "var(--muted-foreground)" }}>
                              {S.getKeyAt} <a href={`https://${info.link}`} target="_blank" rel="noreferrer" className="underline hover:text-white transition-colors">{info.link}</a>
                            </p>
                          </div>
                        );
                      }

                      const displayModels = modelMenuView === "openrouter" ? orModels : info.models;
                      return (
                        <div className="px-1 py-1.5 flex flex-col h-full justify-between">
                          <div>
                            <div className="px-3 py-2 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)", marginBottom: 4 }}>
                              <button onClick={() => setModelMenuView("providers")} className="text-[9px] transition-colors" style={{ color: "rgba(134,134,139,0.6)" }}>{S.back}</button>
                              {modelMenuView === "openrouter" && orLoading
                                ? <span className="text-[9px]" style={{ color: "var(--muted-foreground)" }}>{S.loadingDots}</span>
                                : <span className="text-[9px] font-semibold uppercase text-green-400">{S.connectedLabel}</span>}
                            </div>
                            {displayModels.map((m) => (
                              <button
                                key={m.id}
                                onClick={() => { setActiveModel(m.id); localStorage.setItem("chatrag_model", m.id); setModelMenuOpen(false); }}
                                className="ui-menu-item w-full flex items-center justify-between px-3 py-2 text-[11px] text-left"
                                style={{
                                  background: activeModel === m.id ? "rgba(59,130,246,0.12)" : "transparent",
                                  color: activeModel === m.id ? "#93c5fd" : "#c7c7cc",
                                }}
                               
                               
                              >
                                <span className="font-medium">{m.label}</span>
                                <span className="text-[10px]" style={{ color: "rgba(134,134,139,0.6)" }}>{m.note}</span>
                              </button>
                            ))}
                          </div>
                          <div className="mt-2 pt-1" style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}>
                            <button
                              onClick={() => setEditingProviderKey(modelMenuView)}
                              className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[9px] transition-colors"
                              style={{ color: "rgba(134,134,139,0.55)" }}
                             
                             
                            >
                              <Settings size={9} />
                              {S.changeApiKey}
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>
            {/* Avatar + profile dropdown */}
            <div className="relative" ref={profileRef}>
              <button
                ref={avatarBtnRef}
                onClick={() => setProfileOpen((o) => !o)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold transition-opacity"
                style={{
                  background: "var(--primary)",
                  color: "#fff",
                  outline: profileOpen ? "2px solid var(--primary)" : "none",
                }}
                title={S.profile} aria-label={S.profile}
              >
                A
              </button>
              {profileOpen && (
                <div
                  className="absolute right-0 top-full mt-2 rounded-xl z-50 overflow-hidden"
                  style={{ width: 220, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
                >
                  <div className="px-4 py-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0"
                        style={{ background: "var(--primary)", color: "#fff" }}>
                        {(currentUser?.email || "?")[0].toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[12px] font-medium truncate" style={{ color: "#f5f5f7" }}>{currentUser?.email}</p>
                        <p className="text-[10px] capitalize" style={{ color: "#86868B" }}>{currentUser?.role}</p>
                      </div>
                    </div>
                  </div>
                  <div className="px-2 py-1.5">
                    <button
                      onClick={() => { setProfileOpen(false); setKbBrowserOpen(true); setKbBrowserFolder(null); setKbBrowserSearch(""); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <Database size={12} style={{ color: "#86868B" }} />
                      {S.knowledgeBase}: {S.kbDocs(kbDocs.length)}
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); setMemoryPanelOpen(true); refreshMemories(); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <Bookmark size={12} style={{ color: "#86868B" }} />
                      {S.memory}: {S.memoryItems(memories.length)}
                    </button>
                    <button
                      onClick={() => setLangMenuOpen((o) => !o)}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] transition-colors text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <div className="flex items-center gap-2.5">
                        <Globe size={12} style={{ color: "#86868B" }} />
                        {S.language}
                      </div>
                      <ChevronRight size={10} style={{ color: "#86868B", transform: langMenuOpen ? "rotate(90deg)" : "none", transition: "transform 0.15s" }} />
                    </button>
                    {langMenuOpen && (
                      <div className="mx-1 mb-1 rounded-lg overflow-hidden" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                        {(([["vi", "Tiếng Việt"], ["en", "English"], ["zh", "中文"], ["ja", "日本語"]] as [Lang, string][]).map(([code, label]) => (
                          <button
                            key={code}
                            onClick={() => { handleSetLang(code); setLangMenuOpen(false); }}
                            className="ui-menu-item w-full flex items-center justify-between px-3 py-2 text-[11px] text-left"
                            style={{ color: uiLang === code ? "#f5f5f7" : "#86868B" }}
                           
                           
                          >
                            <span>{label}</span>
                            {uiLang === code && <Check size={11} style={{ color: "#c7c7cc" }} />}
                          </button>
                        )))}
                      </div>
                    )}
                    {currentUser?.role === "admin" && (
                      <button
                        onClick={() => { setProfileOpen(false); setUserMgmtOpen(true); setUserMgmtError(""); refreshUserList(); }}
                        className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                        style={{ color: "#c7c7cc" }}
                      >
                        <Users size={12} style={{ color: "#86868B" }} />
                        {S.userMgmtBtn}
                      </button>
                    )}
                    {currentUser?.role === "admin" && (
                      <button
                        onClick={() => { setProfileOpen(false); setAuditOpen(true); setAuditFilterUser(""); loadAudit(); }}
                        className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                        style={{ color: "#c7c7cc" }}
                      >
                        <BarChart3 size={12} style={{ color: "#86868B" }} />
                        {S.auditBtn}
                      </button>
                    )}
                    <button
                      onClick={() => { setProfileOpen(false); setChangePasswordOpen(true); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <KeyRound size={12} style={{ color: "#86868B" }} />
                      {S.changePasswordTitle}
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); setSessionsOpen(true); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <Monitor size={12} style={{ color: "#86868B" }} />
                      {S.sessionsBtn}
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); setClearDataConfirmOpen(true); setClearDataPassword(""); setClearDataError(""); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#f87171" }}
                    >
                      <RefreshCw size={12} />
                      {S.clearData}
                    </button>
                    <button
                      onClick={() => { setProfileOpen(false); onLogout(); }}
                      className="ui-menu-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[11px] text-left"
                      style={{ color: "#c7c7cc" }}
                    >
                      <LogOut size={12} style={{ color: "#86868B" }} />
                      {S.logoutBtn}
                    </button>
                  </div>
                  <div className="px-4 py-2" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                    <p className="text-[9px]" style={{ color: "var(--muted-foreground)" }}>chatRAG · aansensei</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {mode === "translate" && (
          <TranslatorPanel
            apiKeyGemini={apiKeyGemini}
            apiKeyGroq={apiKeyGroq}
            apiKeyOpenRouter={apiKeyOpenRouter}
            apiKeyOpenAI={apiKeyOpenAI}
            apiKeyCerebras={apiKeyCerebras}
            apiKeyAnthropic={apiKeyAnthropic}
            activeModel={activeModel}
            serverProviders={serverProviders}
            uiLang={uiLang}
          />
        )}

        {memoryPanelOpen && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center"
            style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)" }}
            onClick={() => setMemoryPanelOpen(false)}
          >
            <div
              className="rounded-2xl flex flex-col"
              style={{ width: 500, maxHeight: "80vh", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.6)" }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                <div className="flex items-center gap-2">
                  <Bookmark size={14} style={{ color: "var(--primary)" }} />
                  <h2 className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.memory}</h2>
                </div>
                <button onClick={() => setMemoryPanelOpen(false)} className="p-1 rounded hover:bg-white/5">
                  <XIcon size={14} style={{ color: "#86868B" }} />
                </button>
              </div>

              {/* Tabs */}
              <div className="flex px-5 pt-3 gap-1" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                {(["global", "chat"] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setMemoryTab(tab)}
                    className="px-3 py-1.5 rounded-t text-[11px] font-medium transition-colors"
                    style={{
                      background: memoryTab === tab ? "rgba(59,130,246,0.15)" : "transparent",
                      color: memoryTab === tab ? "var(--primary)" : "var(--muted-foreground)",
                      borderBottom: memoryTab === tab ? "2px solid var(--primary)" : "2px solid transparent",
                    }}
                  >
                    {tab === "global" ? S.globalMemory(memories.length) : S.chatMemory}
                  </button>
                ))}
              </div>

              {/* Tab: Kinh nghiệm (global) */}
              {memoryTab === "global" && (
                <>
                  <div className="px-5 py-3" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                    <p className="text-[10px] mb-2" style={{ color: "#86868B" }}>
                      {S.memoryHint}
                    </p>
                    <div className="flex gap-2 items-start">
                      <textarea
                        value={newMemory}
                        onChange={(e) => setNewMemory(e.target.value)}
                        placeholder={S.memoryExamplePlaceholder}
                        rows={4}
                        className="flex-1 rounded-lg px-3 py-2 text-[12px] resize-y outline-none"
                        style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7", minHeight: 72 }}
                      />
                      <button
                        onClick={addMemory}
                        disabled={!newMemory.trim()}
                        className="px-3 py-2 rounded-lg text-[11px] font-medium shrink-0"
                        style={{
                          background: newMemory.trim() ? "var(--primary)" : "rgba(255,255,255,0.04)",
                          color: newMemory.trim() ? "#fff" : "#52525b",
                          cursor: newMemory.trim() ? "pointer" : "not-allowed",
                        }}
                      >
                        Add
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto scrollbar-hide px-3 py-2">
                    {memories.length === 0 ? (
                      <p className="text-center py-8 text-[11px]" style={{ color: "var(--muted-foreground)" }}>
                        Chưa có memory nào. Thêm thông tin trên để Ciel ghi nhớ.
                      </p>
                    ) : (
                      memories.map((m) => (
                        <div key={m.id} className="group flex items-start gap-2 px-3 py-2 rounded-lg hover:bg-white/5">
                          <Bookmark size={10} className="mt-1 shrink-0" style={{ color: "var(--primary)" }} />
                          <p className="flex-1 text-[12px] leading-relaxed" style={{ color: "#d1d1d6", whiteSpace: "pre-wrap" }}>{m.content}</p>
                          <button onClick={() => deleteMemory(m.id)} className="opacity-0 group-hover:opacity-100 p-1 rounded transition-opacity">
                            <Trash2 size={11} style={{ color: "#f87171" }} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {/* Tab: Chat này (per-chat, accordion) */}
              {memoryTab === "chat" && (() => {
                const noteChats = chats
                  .filter((c) => (c.messages && c.messages.length > 0) || (Array.isArray(c.notes) && c.notes.length > 0))
                  .sort((a, b) => {
                    if (a.id === activeChatId) return -1;
                    if (b.id === activeChatId) return 1;
                    return b.createdAt - a.createdAt;
                  })
                  .slice(0, 20);
                return (
                  <div className="flex-1 overflow-y-auto scrollbar-hide px-3 py-3">
                    {noteChats.length === 0 ? (
                      <p className="text-center py-8 text-[11px]" style={{ color: "var(--muted-foreground)" }}>
                        {S.noChatsForNotes}
                      </p>
                    ) : (
                      noteChats.map((chat) => {
                        const notes: string[] = Array.isArray(chat.notes) ? chat.notes : chat.notes ? [chat.notes as unknown as string] : [];
                        const isOpen = expandedChatNotes.has(chat.id);
                        const isActive = chat.id === activeChatId;
                        const questions = chat.messages.filter((m) => m.role === "user").slice(-10);
                        const noteInput = chatNoteInputs[chat.id] || "";
                        return (
                          <div key={chat.id} className="mb-2 rounded-lg overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.06)" }}>
                            <div
                              className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-white/5"
                              onClick={() => toggleChatNoteExpand(chat.id)}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {isOpen ? <ChevronDown size={12} style={{ color: "#86868B" }} /> : <ChevronRight size={12} style={{ color: "#86868B" }} />}
                                <span className="text-[12px] truncate" style={{ color: "#f5f5f7" }}>{chat.title || S.newChat}</span>
                                {isActive && (
                                  <span className="text-[9px] px-1.5 py-0.5 rounded shrink-0" style={{ background: "rgba(59,130,246,0.15)", color: "var(--primary)" }}>
                                    {S.activeChatBadge}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>{S.noteCount(notes.length)}</span>
                                <button
                                  onClick={(e) => { e.stopPropagation(); clearChatNotes(chat.id); }}
                                  className="p-1 rounded hover:bg-white/10"
                                  title={S.clearNotesTitle}
                                >
                                  <XIcon size={12} style={{ color: "#f87171" }} />
                                </button>
                              </div>
                            </div>
                            {isOpen && (
                              <div className="px-3 pb-3 pt-1" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                                <div className="mb-3">
                                  <p className="text-[10px] font-medium mb-1.5" style={{ color: "#86868B" }}>{S.chatConversation}</p>
                                  {questions.length === 0 ? (
                                    <p className="text-[11px]" style={{ color: "var(--muted-foreground)" }}>{S.noQuestionsYet}</p>
                                  ) : (
                                    <div className="flex flex-col gap-1">
                                      {questions.map((m) => (
                                        <p key={m.id} className="text-[11px] leading-relaxed truncate" style={{ color: "#a1a1a6" }}>• {m.content}</p>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div>
                                  <p className="text-[10px] font-medium mb-1.5" style={{ color: "#86868B" }}>{S.chatNotes}</p>
                                  {notes.length === 0 ? (
                                    <p className="text-[11px] mb-2" style={{ color: "var(--muted-foreground)" }}>{S.noNotesYet}</p>
                                  ) : (
                                    notes.map((note, idx) => (
                                      <div key={idx} className="group flex items-start gap-2 px-2 py-1.5 rounded hover:bg-white/5">
                                        <Bookmark size={10} className="mt-0.5 shrink-0" style={{ color: "var(--primary)" }} />
                                        <p className="flex-1 text-[11px] leading-relaxed" style={{ color: "#d1d1d6", whiteSpace: "pre-wrap" }}>{note}</p>
                                        <button onClick={() => deleteChatNote(chat.id, idx)} className="opacity-0 group-hover:opacity-100 p-1 rounded transition-opacity">
                                          <Trash2 size={10} style={{ color: "#f87171" }} />
                                        </button>
                                      </div>
                                    ))
                                  )}
                                  <div className="flex gap-2 items-start mt-2">
                                    <textarea
                                      value={noteInput}
                                      onChange={(e) => setChatNoteInputs((prev) => ({ ...prev, [chat.id]: e.target.value }))}
                                      onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addChatNote(chat.id, noteInput); } }}
                                      placeholder={S.addNotePlaceholder}
                                      rows={2}
                                      className="flex-1 rounded-lg px-2.5 py-1.5 text-[11px] resize-y outline-none"
                                      style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7", minHeight: 44 }}
                                    />
                                    <button
                                      onClick={() => addChatNote(chat.id, noteInput)}
                                      disabled={!noteInput.trim()}
                                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium shrink-0"
                                      style={{
                                        background: noteInput.trim() ? "var(--primary)" : "rgba(255,255,255,0.04)",
                                        color: noteInput.trim() ? "#fff" : "#52525b",
                                        cursor: noteInput.trim() ? "pointer" : "not-allowed",
                                      }}
                                    >
                                      {S.addBtn}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {kbBrowserOpen && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center"
            style={{ background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)" }}
            onClick={() => { setKbBrowserOpen(false); setSelectedKbFolders(new Set()); }}
          >
            <div
              className="rounded-2xl flex flex-col"
              style={{ width: 680, maxHeight: "78vh", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.6)" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                <div className="flex items-center gap-2">
                  <Database size={14} style={{ color: "#3B82F6" }} />
                  <h2 className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.knowledgeBase}</h2>
                  <span className="text-[10px]" style={{ color: "#86868B" }}>{S.kbBrowserCounts(kbDocs.length, folderGroups.filter((e) => e.name !== "default").length)}</span>
                </div>
                <button onClick={() => { setKbBrowserOpen(false); setSelectedKbFolders(new Set()); }} className="p-1 rounded hover:bg-white/5">
                  <XIcon size={14} style={{ color: "#86868B" }} />
                </button>
              </div>
              <div className="px-5 py-3 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                <input
                  value={kbBrowserSearch}
                  onChange={(e) => setKbBrowserSearch(e.target.value)}
                  placeholder={S.searchFiles}
                  className="flex-1 rounded-lg px-3 py-2 text-[12px] outline-none"
                  style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7" }}
                />
                {kbBrowserFolder && (
                  <button
                    onClick={() => setKbBrowserFolder(null)}
                    className="px-3 py-2 rounded-lg text-[11px]"
                    style={{ background: "rgba(255,255,255,0.04)", color: "#c7c7cc" }}
                  >
                    {S.backToAllFolders}
                  </button>
                )}
              </div>
              {selectedKbFolders.size > 0 && (
                <div className="px-5 py-2 flex items-center justify-between" style={{ background: "rgba(59,130,246,0.08)", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                  <span className="text-[11px]" style={{ color: "#93c5fd" }}>{S.selectedCount(selectedKbFolders.size)}</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setSelectedKbFolders(new Set())}
                      className="text-[11px] px-2 py-1 rounded-lg"
                      style={{ color: "#86868B" }}
                    >
                      {S.clearSelection}
                    </button>
                    <button
                      onClick={() => {
                        const names = Array.from(selectedKbFolders);
                        requestKbDelete(() => deleteFolderGroup(names));
                        setSelectedKbFolders(new Set());
                      }}
                      className="text-[11px] px-3 py-1.5 rounded-lg font-medium flex items-center gap-1.5"
                      style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
                    >
                      <Trash2 size={11} />
                      {S.deleteSelected}
                    </button>
                  </div>
                </div>
              )}
              <div className="flex-1 overflow-y-auto scrollbar-hide">
                {!kbBrowserFolder ? (
                  <div className="px-3 py-2">
                    {folderGroups.map((entry) => {
                      if (entry.kind === "flat") {
                        if (entry.name === "default") return null;
                        const matchCount = kbBrowserSearch
                          ? entry.files.filter((d) => d.source.toLowerCase().includes(kbBrowserSearch.toLowerCase())).length
                          : entry.files.length;
                        if (kbBrowserSearch && matchCount === 0) return null;
                        return renderKbBrowserFolderRow(entry.name, entry.name, entry.files, matchCount);
                      }
                      const childMatches = entry.children.map((c) => ({
                        ...c,
                        matchCount: kbBrowserSearch
                          ? c.files.filter((d) => d.source.toLowerCase().includes(kbBrowserSearch.toLowerCase())).length
                          : c.files.length,
                      }));
                      const totalMatch = childMatches.reduce((sum, c) => sum + c.matchCount, 0);
                      if (kbBrowserSearch && totalMatch === 0) return null;
                      const isGroupExpanded = expandedFolders.has(entry.name);
                      return (
                        <div key={entry.name}>
                          <div className="group/kbf flex items-center gap-2 px-3 py-2.5 rounded-lg hover:bg-white/5">
                            <button
                              onClick={() => setExpandedFolders((prev) => {
                                const next = new Set(prev);
                                next.has(entry.name) ? next.delete(entry.name) : next.add(entry.name);
                                return next;
                              })}
                              className="flex-shrink-0"
                              style={{ color: "#4a9eff" }}
                            >
                              {isGroupExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                            </button>
                            <FolderOpen size={14} style={{ color: "#fbbf24", flexShrink: 0 }} />
                            <span className="flex-1 text-left text-[12px] font-semibold truncate" style={{ color: "#f5f5f7" }}>{entry.name}</span>
                            <span className="text-[10px] shrink-0" style={{ color: "#86868B" }}>{S.filesCount(totalMatch)}</span>
                            {confirmingDelete === entry.name ? (
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[10px]" style={{ color: "#f87171" }}>{S.deleteFolderGroupConfirm}</span>
                                <button onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); requestKbDelete(() => deleteFolderGroup(entry.children.map((c) => c.fullName))); }} className="px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}>{S.yes}</button>
                                <button onClick={(e) => { e.stopPropagation(); setConfirmingDelete(null); }} className="px-1.5 py-0.5 rounded text-[10px]" style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}>✕</button>
                              </div>
                            ) : (
                              currentUser?.role === "admin" && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); setConfirmingDelete(entry.name); }}
                                  className="p-1 rounded hover:bg-white/10 shrink-0 opacity-0 group-hover/kbf:opacity-100 transition-opacity"
                                  title={S.deleteEntireFolder} aria-label={S.deleteEntireFolder}
                                >
                                  <Trash2 size={11} style={{ color: "#86868B" }} />
                                </button>
                              )
                            )}
                          </div>
                          {isGroupExpanded && childMatches
                            .filter((c) => !kbBrowserSearch || c.matchCount > 0)
                            .map((c) => renderKbBrowserFolderRow(c.fullName, c.label, c.files, c.matchCount, true))}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-3 py-2">
                    {(folderMap[kbBrowserFolder] || [])
                      .filter((d) => !kbBrowserSearch || d.source.toLowerCase().includes(kbBrowserSearch.toLowerCase()))
                      .map((d) => {
                        const filename = d.source.split("/").pop()?.split("\\").pop() || d.source;
                        const broken = d.has_file === false;
                        return (
                          <div key={d.document_id} className="group/kbdoc flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-white/5">
                            <FileType2 size={12} style={{ color: broken ? "#f59e0b" : "#86868B", flexShrink: 0 }} />
                            <span className="flex-1 text-[12px] truncate" style={{ color: broken ? "#d4b48a" : "#d1d1d6" }} title={filename + (broken ? ` (${S.fileMissing})` : "")}>
                              {filename}{broken && <span className="ml-1.5 text-[9px]" style={{ color: "#f59e0b" }}>· {S.noFile}</span>}
                            </span>
                            {d.sensitivity && SENSITIVITY_BADGE[d.sensitivity] && (
                              <span
                                className="text-[9px] font-medium px-1.5 py-0.5 rounded shrink-0"
                                style={{ color: SENSITIVITY_BADGE[d.sensitivity].color, background: SENSITIVITY_BADGE[d.sensitivity].bg }}
                              >
                                {SENSITIVITY_BADGE[d.sensitivity].label}
                              </span>
                            )}
                            <span className="text-[10px] shrink-0" style={{ color: "var(--muted-foreground)" }}>{S.chunksLabel(d.chunk_count)}</span>
                            {kbBrowserConfirmDeleteDoc === d.document_id ? (
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[10px]" style={{ color: "#f87171" }}>{S.deleteFolderConfirm}</span>
                                <button onClick={() => { setKbBrowserConfirmDeleteDoc(null); requestKbDelete(() => deleteKbDoc(d.document_id, filename)); }} className="px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}>{S.yes}</button>
                                <button onClick={() => setKbBrowserConfirmDeleteDoc(null)} className="px-1.5 py-0.5 rounded text-[10px]" style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}>✕</button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover/kbdoc:opacity-100 transition-opacity">
                                {canActOnCollection(d.collection || kbBrowserFolder || "") && (
                                  <select
                                    value={d.sensitivity || "internal"}
                                    onChange={(e) => updateDocSensitivity(d.document_id, e.target.value)}
                                    className="text-[10px] rounded px-1 py-0.5 outline-none cursor-pointer"
                                    style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc", border: "1px solid rgba(255,255,255,0.1)" }}
                                    title={S.sensitivityLabel}
                                  >
                                    <option value="public" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{S.sensitivityPublic}</option>
                                    <option value="internal" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{S.sensitivityInternal}</option>
                                    <option value="confidential" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{S.sensitivityConfidential}</option>
                                    <option value="secret" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{S.sensitivitySecret}</option>
                                  </select>
                                )}
                                {canActOnCollection(d.collection || kbBrowserFolder || "") && <select
                                  value=""
                                  onChange={(e) => { if (e.target.value) { moveDocument(d.document_id, e.target.value); setKbBrowserFolder(e.target.value); } }}
                                  className="text-[10px] rounded px-1 py-0.5 outline-none cursor-pointer"
                                  style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc", border: "1px solid rgba(255,255,255,0.1)" }}
                                  title={S.moveToFolder} aria-label={S.moveToFolder}
                                >
                                  <option value="">{S.moveToPlaceholder}</option>
                                  {Object.keys(folderMap).filter((f) => f !== kbBrowserFolder && canActOnCollection(f)).map((f) => (
                                    <option key={f} value={f}>{f}</option>
                                  ))}
                                </select>}
                                {broken ? canActOnCollection(d.collection || kbBrowserFolder || "") && (
                                  <label className="px-2 py-1 rounded text-[10px] cursor-pointer" style={{ background: "rgba(245,158,11,0.18)", color: "#fcd34d" }}>
                                    {S.reupload}
                                    <input type="file" className="hidden" onChange={async (e) => {
                                      const f = e.target.files?.[0]; if (!f) return;
                                      const form = new FormData(); form.append("file", f);
                                      const r = await fetch(`/ingest/documents/${d.document_id}/relink`, { method: "POST", body: form });
                                      if (r.ok) { addToast(S.relinked(filename), "success"); loadKbDocs(); } else { addToast(S.reuploadFailed, "error"); }
                                      e.target.value = "";
                                    }} />
                                  </label>
                                ) : (
                                  <button onClick={() => setKbViewerDoc(d)} className="px-2 py-1 rounded text-[10px]" style={{ background: "rgba(59,130,246,0.18)", color: "#93c5fd" }}>{S.viewDocument}</button>
                                )}
                                {canActOnCollection(d.collection || kbBrowserFolder || "") ? (
                                  <button onClick={() => setKbBrowserConfirmDeleteDoc(d.document_id)} className="p-1 rounded hover:bg-white/10" title={S.deleteDocument} aria-label={S.deleteDocument}>
                                    <Trash2 size={11} style={{ color: "#86868B" }} />
                                  </button>
                                ) : (
                                  <button
                                    onClick={() => submitDeleteRequest(d.collection || kbBrowserFolder || "", d.document_id, filename)}
                                    className="p-1 rounded hover:bg-white/10"
                                    title={S.requestDeleteFile} aria-label={S.requestDeleteFile}
                                  >
                                    <Send size={11} style={{ color: "#86868B" }} />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Document viewer modal */}
        {kbViewerDoc && (() => {
          const filename = kbViewerDoc.source.split("/").pop()?.split("\\").pop() || kbViewerDoc.source;
          const fileUrl = `/ingest/documents/${kbViewerDoc.document_id}/file`;
          const downloadFile = async () => {
            try {
              const res = await fetch(fileUrl);
              if (!res.ok) return;
              const blob = await res.blob();
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = filename;
              a.click();
              URL.revokeObjectURL(a.href);
            } catch { /* ignore */ }
          };
          return (
            <div
              className="fixed inset-0 z-[200] flex items-center justify-center"
              style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(4px)" }}
              onClick={(e) => { if (e.target === e.currentTarget) setKbViewerDoc(null); }}
            >
              <div
                className="flex flex-col rounded-2xl overflow-hidden"
                style={{
                  width: "min(900px, 92vw)",
                  height: "min(700px, 90vh)",
                  background: "#1C1C1E",
                  border: "1px solid rgba(255,255,255,0.1)",
                  boxShadow: "0 32px 80px rgba(0,0,0,0.6)",
                }}
              >
                {/* Header */}
                <div className="flex items-center gap-3 px-5 py-3.5 shrink-0" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
                  <FileType2 size={15} style={{ color: "#86868B", flexShrink: 0 }} />
                  <span className="flex-1 text-[13px] font-medium truncate" style={{ color: "#f5f5f7" }} title={filename}>{filename}</span>
                  <button
                    onClick={downloadFile}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-opacity"
                    style={{ background: "rgba(59,130,246,0.15)", color: "#93c5fd", border: "1px solid rgba(59,130,246,0.2)" }}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                    Download
                  </button>
                  <button
                    onClick={() => setKbViewerDoc(null)}
                    className="w-7 h-7 flex items-center justify-center rounded-lg transition-colors"
                    style={{ color: "#86868B" }}
                  >
                    <X size={14} />
                  </button>
                </div>

                {/* Body */}
                <div className="flex-1 min-h-0 relative" style={{ background: "#111" }}>
                  {!kbViewerContent || kbViewerContent.kind === "loading" ? (
                    <div className="w-full h-full flex items-center justify-center">
                      <Loader size={20} className="animate-spin" style={{ color: "#86868B" }} />
                    </div>
                  ) : kbViewerContent.kind === "pdf" ? (
                    <iframe
                      src={`${kbViewerContent.url}#toolbar=1&navpanes=0&scrollbar=1${kbViewerDoc?.openAtPage ? `&page=${kbViewerDoc.openAtPage}` : ""}`}
                      className="w-full h-full border-0"
                      title={filename}
                    />
                  ) : kbViewerContent.kind === "image" ? (
                    <div className="w-full h-full flex items-center justify-center p-6">
                      <img src={kbViewerContent.url} alt={filename} className="max-w-full max-h-full object-contain rounded-lg" />
                    </div>
                  ) : kbViewerContent.kind === "html" ? (
                    <div
                      className="w-full h-full overflow-y-auto p-6 selectable-text kb-doc-preview"
                      style={{ background: "#fff", color: "#111" }}
                      dangerouslySetInnerHTML={{ __html: kbViewerContent.html }}
                    />
                  ) : kbViewerContent.kind === "text" ? (
                    <pre className="w-full h-full overflow-auto p-6 text-[12px] selectable-text" style={{ color: "#d1d1d6", whiteSpace: "pre-wrap" }}>
                      {kbViewerContent.text}
                    </pre>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-4">
                      <FileType2 size={48} style={{ color: "#3C3C3E" }} />
                      <div className="text-center">
                        <p className="text-[14px] font-medium" style={{ color: "#f5f5f7" }}>{filename}</p>
                        <p className="text-[12px] mt-1" style={{ color: "#86868B" }}>{S.cannotPreview}</p>
                      </div>
                      <button
                        onClick={downloadFile}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-medium transition-opacity"
                        style={{ background: "rgba(59,130,246,0.2)", color: "#93c5fd", border: "1px solid rgba(59,130,246,0.25)" }}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        {S.downloadFile(filename)}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Messages area */}
        <div
          ref={messagesContainerRef}
          className={`flex-1 ${isEmpty ? "overflow-hidden" : "overflow-y-auto"} scrollbar-hide relative`}
          style={{ display: mode === "translate" ? "none" : undefined }}
          onScroll={(e) => {
            const el = e.currentTarget;
            const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            const scrolled = distFromBottom > 120;
            userScrolledRef.current = scrolled;
            setShowScrollBtn(scrolled);
          }}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false); }}
          onDrop={(e) => {
            e.preventDefault(); setDragOver(false);
            const files = Array.from(e.dataTransfer.files).filter((f) => /\.(pdf|png|jpg|jpeg|docx|xlsx)$/i.test(f.name));
            files.forEach(async (file) => {
              const form = new FormData();
              form.append("file", file); form.append("collection", "default");
              addToast(S.uploadingFile(file.name), "info");
              try {
                const res = await fetch("/ingest/upload", { method: "POST", body: form });
                if (!res.ok) { addToast(S.uploadFailed(file.name), "error"); return; }
                const data = await res.json();
                const job: UploadJob = { jobId: data.job_id, filename: file.name, status: "queued" };
                setUploadJobs((prev) => [job, ...prev]);
                pollJob(job.jobId, job.filename);
              } catch { addToast(S.uploadFailed(file.name), "error"); }
            });
          }}
        >
          {dragOver && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center animate-toast-in"
              style={{ background: "rgba(10,102,194,0.06)", border: "2px dashed rgba(59,130,246,0.4)", backdropFilter: "blur(4px)" }}>
              <Upload size={32} style={{ color: "#3B82F6", opacity: 0.7 }} />
              <p className="mt-3 text-sm font-medium" style={{ color: "#93c5fd" }}>{S.dropToIngest}</p>
            </div>
          )}
          {isEmpty ? (
            <EmptyState onSuggestion={(text) => sendMessage(text)} suggestions={suggestions} loadingSuggestions={loadingSuggestions} uiLang={uiLang} />
          ) : (
            <div className="max-w-[850px] mx-auto px-6 pt-8 pb-4">
              {messages.map((msg, idx) => (
                <ChatMessage
                  key={msg.id}
                  message={msg}
                  onSourceClick={handleSourceClick}
                  onOpenSource={(source) => { setActiveSource(source); setActiveSourceId(source.id); }}
                  activeSource={activeSourceId}
                  onFollowUp={(t) => sendMessage(t)}
                  uiLang={uiLang}
                  availableModels={availableModelsForRegenerate}
                  onRegenerate={
                    msg.role === "assistant" && messages[idx - 1]?.role === "user" && !isProcessing
                      ? (modelId?: string) => {
                          const prev = messages[idx - 1];
                          const drafts = draftsFromMarkers(prev.images);
                          if (prev.images?.length && drafts.length !== prev.images.length) {
                            addToast(S.imageAttachedReload, "error");
                            return;
                          }
                          sendMessage(prev.content, modelId, undefined, undefined, drafts);
                        }
                      : undefined
                  }
                  onSuggestWebSearch={
                    messages[idx - 1]?.role === "user" && !isProcessing
                      ? () => {
                          const prev = messages[idx - 1];
                          const drafts = draftsFromMarkers(prev.images);
                          if (prev.images?.length && drafts.length !== prev.images.length) {
                            addToast(S.imageAttachedReload, "error");
                            return;
                          }
                          sendMessage(prev.content, undefined, true, undefined, drafts);
                        }
                      : undefined
                  }
                  onFeedback={
                    msg.role === "assistant" && messages[idx - 1]?.role === "user"
                      ? (rating) => submitFeedback(msg.id, messages[idx - 1].content, msg.content, rating, msg.model, (msg.sources || []).map((s) => s.documentId).filter((d): d is string => !!d))
                      : undefined
                  }
                  onEdit={
                    msg.role === "user" && !isProcessing
                      ? (newContent: string) => editMessage(msg.id, newContent)
                      : undefined
                  }
                />
              ))}
              {isProcessing && <RAGProcessing step={processingStep} label={processingLabel} sources={readingSources} uiLang={uiLang} />}
              <div ref={messagesEndRef} />
            </div>
          )}
          <div className="sticky bottom-6 w-full h-0 overflow-visible pointer-events-none z-10">
            <button
              onClick={() => {
                userScrolledRef.current = false;
                setShowScrollBtn(false);
                messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
              }}
              className="absolute bottom-0 right-6 flex items-center justify-center pointer-events-auto"
              aria-label={S.scrollToBottom}
              title={S.scrollToBottom}
              style={{
                width: "36px",
                height: "36px",
                background: "rgba(28,28,30,0.9)",
                border: "1px solid rgba(255,255,255,0.12)",
                color: "#fff",
                opacity: showScrollBtn ? 1 : 0,
                pointerEvents: showScrollBtn ? "auto" : "none",
                borderRadius: "var(--radius-control)",
              }}
            >
              <ArrowDown size={18} />
            </button>
          </div>
        </div>

        {/* Input area */}
        <div
          className="shrink-0 px-6 pb-4 pt-2"
          style={{
            background: "var(--background)",
            display: mode === "translate" ? "none" : undefined,
          }}
        >
          <div className="max-w-[850px] mx-auto">
            {browsePreview && (
              <div
                className="flex items-center gap-2 mb-2 px-3 py-1.5 rounded-xl text-xs"
                style={{ background: "rgba(10,102,194,0.12)", border: "1px solid rgba(10,102,194,0.25)", color: "#8BB8E8" }}
              >
                {isBrowsing ? (
                  <span style={{ animation: "spin 1s linear infinite", display: "inline-block" }}>⏳</span>
                ) : (
                  <span>📄</span>
                )}
                <span className="font-medium">{isBrowsing ? "Đang đọc..." : "Đang đọc:"}</span>
                <span style={{ color: "#A8C8F0" }}>{browsePreview.domain}</span>
                <span className="truncate opacity-60" style={{ maxWidth: 260 }}>{browsePreview.url}</span>
              </div>
            )}
            <ContextBar
              scope={chatScope}
              collections={[
                ...Object.entries(folderMap)
                  .filter(([name]) => name !== "default")
                  .map(([name, docs]) => ({ name, doc_count: docs.length }))
                  .sort((a, b) => a.name.localeCompare(b.name)),
                ...pendingFolders
                  .filter((pf) => !folderMap[pf])
                  .map((pf) => ({ name: pf, doc_count: 0 })),
              ]}
              hybridMode={hybridMode}
              totalDocs={kbDocs.length}
              onScopeChange={(s) => { setChatScope(s); fetchSuggestions(s, uiLang); }}
              onHybridChange={(h) => { setHybridMode(h); localStorage.setItem("chatrag_hybrid", String(h)); }}
              effort={effortMode}
              onEffortChange={(e) => { setEffortMode(e); localStorage.setItem("chatrag_effort", e); }}
              uiLang={uiLang}
            />
            {(pendingImages.length > 0 || visionWarning || imageError) && (
              <div className="mb-2 flex flex-col gap-2">
                {pendingImages.length > 0 && (
                  <>
                    <p className="text-[11px]" style={{ color: "var(--muted-foreground)" }}>{S.imageHint}</p>
                    <ChatImageStrip
                      images={pendingImages}
                      onRemove={(id) => setPendingImages((prev) => prev.filter((img) => img.id !== id))}
                      removeLabel={S.removeImage}
                      attachedLabel={S.imageAttached}
                      missingPreviewLabel={S.imageAttachedReload}
                    />
                  </>
                )}
                {visionWarning && (
                  <p className="text-[12px]" style={{ color: "#fbbf24" }}>{visionWarning}</p>
                )}
                {imageError && (
                  <p className="text-[12px]" style={{ color: "#f87171" }}>{imageError}</p>
                )}
              </div>
            )}
            {composerDragOver && (
              <p className="mb-2 text-[12px]" style={{ color: "var(--text-secondary)" }}>{S.dropImageToAsk}</p>
            )}
            <div
              className="composer-shell flex flex-col gap-2 px-4 py-3"
              data-focused={inputFocused ? "true" : "false"}
              data-web={webSearchMode ? "true" : "false"}
              onDragOver={(e) => {
                if (![...e.dataTransfer.types].includes("Files")) return;
                e.preventDefault();
                e.stopPropagation();
                setComposerDragOver(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setComposerDragOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setComposerDragOver(false);
                attachChatImages(imageFilesFromList(e.dataTransfer.files));
              }}
            >
            <div className="flex items-end gap-3 max-md:flex-wrap max-md:gap-2">
              <input
                ref={chatFileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  files.forEach(async (file) => {
                    const form = new FormData();
                    form.append("file", file); form.append("collection", "default");
                    addToast(S.uploadingFile(file.name), "info");
                    try {
                      const res = await fetch("/ingest/upload", { method: "POST", body: form });
                      if (!res.ok) { addToast(S.uploadFailed(file.name), "error"); return; }
                      const data = await res.json();
                      const job: UploadJob = { jobId: data.job_id, filename: file.name, status: "queued" };
                      setUploadJobs((prev) => [job, ...prev]);
                      pollJob(job.jobId, job.filename);
                    } catch { addToast(S.uploadFailed(file.name), "error"); }
                  });
                  e.target.value = "";
                }}
              />
              <div className="relative shrink-0" ref={templateMenuRef}>
                <button
                  type="button"
                  className="ui-icon-btn w-8 h-8"
                  title={S.promptTemplatesBtn}
                  aria-label={S.promptTemplatesBtn}
                  aria-expanded={templateMenuOpen}
                  onClick={() => setTemplateMenuOpen((v) => !v)}
                  style={templateMenuOpen ? { color: "var(--primary)" } : undefined}
                >
                  <LayoutTemplate size={16} />
                </button>
                {templateMenuOpen && (
                  <div
                    className="absolute left-0 bottom-full mb-2 rounded-xl overflow-hidden z-50 py-1 scrollbar-thin"
                    style={{ minWidth: 240, maxHeight: 320, overflowY: "auto", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
                  >
                    <div className="px-3 py-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                      <p className="text-[9px] font-semibold tracking-wider uppercase" style={{ color: "var(--muted-foreground)" }}>{S.promptTemplatesHeader}</p>
                    </div>
                    {promptTemplates.length > 6 && (
                      <div className="px-2 pt-1.5 pb-1">
                        <div className="relative">
                          <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: "var(--muted-foreground)" }} />
                          <input
                            value={templateSearch}
                            onChange={(e) => setTemplateSearch(e.target.value)}
                            placeholder={S.templateSearchPlaceholder}
                            className="w-full pl-6 pr-2 py-1.5 rounded-lg text-[11px] outline-none"
                            style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7" }}
                          />
                        </div>
                      </div>
                    )}
                    {visibleTemplates.length === 0 && (
                      <p className="px-3 py-3 text-[10px] text-center" style={{ color: "var(--muted-foreground)" }}>{S.templateNoResults}</p>
                    )}
                    {visibleTemplates.map((t) => (
                      <div key={t.id} className="group/tpl flex items-center px-1">
                        <button
                          onClick={() => applyTemplate(t)}
                          className="flex-1 text-left px-2 py-2 text-[11px] rounded-lg transition-colors truncate"
                          style={{ color: "#c7c7cc" }}
                         
                         
                        >
                          {t.name}
                        </button>
                        <button
                          onClick={() => applyTemplate(t, true)}
                          title={S.useAndSendTitle}
                          className="p-1.5 rounded opacity-0 group-hover/tpl:opacity-100 transition-opacity"
                        >
                          <ArrowUp size={10} style={{ color: "#60a5fa" }} />
                        </button>
                        <button
                          onClick={() => togglePinTemplate(t.id)}
                          title={t.pinned ? S.unpinTemplateTitle : S.pinTemplateTitle}
                          className={`p-1.5 rounded transition-opacity ${t.pinned ? "opacity-100" : "opacity-0 group-hover/tpl:opacity-100"}`}
                        >
                          <Star size={10} style={{ color: t.pinned ? "#f5a623" : "#86868B" }} fill={t.pinned ? "#f5a623" : "none"} />
                        </button>
                        <button
                          onClick={() => startEditTemplate(t)}
                          title={S.editTemplateTitle}
                          className="p-1.5 rounded opacity-0 group-hover/tpl:opacity-100 transition-opacity"
                        >
                          <Pencil size={10} style={{ color: "#86868B" }} />
                        </button>
                        <button
                          onClick={() => deleteTemplate(t.id)}
                          title={S.deleteTemplateTitle}
                          className="p-1.5 rounded opacity-0 group-hover/tpl:opacity-100 transition-opacity"
                        >
                          <XIcon size={10} style={{ color: "#f87171" }} />
                        </button>
                      </div>
                    ))}
                    <div className="px-1 pt-1" style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}>
                      {addingTemplate ? (
                        <div className="p-2 flex flex-col gap-1.5">
                          <input
                            autoFocus
                            value={newTemplateName}
                            onChange={(e) => setNewTemplateName(e.target.value)}
                            placeholder={S.templateNamePlaceholder}
                            className="px-2 py-1.5 rounded-lg text-[11px] outline-none"
                            style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7" }}
                          />
                          <textarea
                            value={newTemplatePrompt}
                            onChange={(e) => setNewTemplatePrompt(e.target.value)}
                            placeholder={S.templatePromptPlaceholder}
                            rows={2}
                            className="px-2 py-1.5 rounded-lg text-[11px] outline-none resize-none"
                            style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.08)", color: "#f5f5f7" }}
                          />
                          <p className="px-0.5 text-[9px] leading-snug select-none" style={{ color: "rgba(134,134,139,0.6)" }}>{S.templatePlaceholderHint}</p>
                          <div className="flex gap-1.5">
                            <button
                              onClick={addTemplate}
                              disabled={!newTemplateName.trim() || !newTemplatePrompt.trim()}
                              className="flex-1 py-1.5 rounded-lg text-[10px] font-medium"
                              style={{
                                background: newTemplateName.trim() && newTemplatePrompt.trim() ? "var(--primary)" : "rgba(255,255,255,0.04)",
                                color: newTemplateName.trim() && newTemplatePrompt.trim() ? "#fff" : "#52525b",
                              }}
                            >
                              {S.saveBtn}
                            </button>
                            <button
                              onClick={() => { setAddingTemplate(false); setEditingTemplateId(null); setNewTemplateName(""); setNewTemplatePrompt(""); }}
                              className="flex-1 py-1.5 rounded-lg text-[10px] font-medium"
                              style={{ background: "rgba(255,255,255,0.04)", color: "#c7c7cc" }}
                            >
                              {S.cancel}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => setAddingTemplate(true)}
                          className="w-full flex items-center gap-1.5 px-2 py-2 text-[11px] rounded-lg transition-colors"
                          style={{ color: "rgba(134,134,139,0.7)" }}
                         
                         
                        >
                          <Plus size={11} />
                          {S.addTemplateBtn}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                className="ui-icon-btn shrink-0 w-8 h-8"
                title={webSearchMode ? S.webSearchOn : S.webSearchOff}
                aria-label={webSearchMode ? S.webSearchOn : S.webSearchOff}
                aria-pressed={webSearchMode}
                onClick={() => setWebSearchMode((v) => !v)}
                style={{
                  color: webSearchMode ? "var(--primary)" : "var(--muted-foreground)",
                  border: webSearchMode ? "1px solid var(--primary)" : "1px solid transparent",
                }}
              >
                <Globe size={16} />
              </button>
              <button
                type="button"
                className="ui-icon-btn shrink-0 w-8 h-8"
                title={S.attachFile}
                aria-label={S.attachFile}
                onClick={() => chatFileInputRef.current?.click()}
              >
                <Paperclip size={16} />
              </button>
              <input
                ref={chatImageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                multiple
                className="hidden"
                onChange={(e) => {
                  attachChatImages(imageFilesFromList(e.target.files || []));
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="ui-icon-btn shrink-0 w-8 h-8"
                title={S.attachImage}
                aria-label={S.attachImage}
                onClick={() => chatImageInputRef.current?.click()}
              >
                <ImageIcon size={16} />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  autoResize();
                }}
                onFocus={() => setInputFocused(true)}
                onBlur={() => setInputFocused(false)}
                onPaste={(e) => {
                  const files = filesFromClipboard(e.clipboardData?.items);
                  if (!files.length) return;
                  e.preventDefault();
                  attachChatImages(files);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder={webSearchMode ? S.webPlaceholder : S.chatPlaceholder}
                className="flex-1 bg-transparent resize-none outline-none text-sm leading-relaxed py-[5px] scrollbar-thin max-md:order-first max-md:basis-full"
                style={{
                  color: "#F5F5F7",
                  caretColor: "#3B82F6",
                  maxHeight: "160px",
                  overflowY: "auto",
                  fontFamily: "inherit",
                }}
              />

              {(isProcessing || isStreaming) ? (
                <button
                  type="button"
                  onClick={stopGeneration}
                  className="composer-stop shrink-0 h-8 px-2 flex items-center justify-center gap-1 max-md:ml-auto"
                  title={S.stopBtn}
                  aria-label={S.stopBtn}
                >
                  <Square size={11} fill="currentColor" />
                  <span className="text-[11px] font-medium">{S.stopBtn}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => sendMessage()}
                  disabled={!input.trim() && pendingImages.length === 0}
                  className="composer-send shrink-0 w-8 h-8 flex items-center justify-center max-md:ml-auto"
                  aria-label={S.sendMessage}
                  title={S.sendMessage}
                >
                  <ArrowUp size={14} strokeWidth={2.5} />
                </button>
              )}
            </div>
            </div>


            <p className="text-center text-[11px] mt-2.5 select-none" style={{ color: "var(--muted-foreground)" }}>
              {S.disclaimer}{" "}
              <span>|</span>{" "}
              {S.copyright}
            </p>
          </div>
        </div>
      </div>

      {/* Source Panel */}
      {activeSource && (
        <SourcePanel
          source={activeSource}
          uiLang={uiLang}
          onClose={() => {
            setActiveSource(null);
            setActiveSourceId(null);
          }}
          onOpenDoc={(title) => {
            // Scroll KB section into view and highlight the doc
            setTimeout(() => kbSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
            // Expand all folders to find the doc
            setExpandedFolders(new Set(collections.map((c) => c.name).concat(["default"])));
          }}
          onViewInApp={(doc) => setKbViewerDoc(doc as KBDocument)}
        />
      )}

      {deletingChatId && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setDeletingChatId(null)}
        >
          <div
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 320, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(239,68,68,0.15)" }}>
                <Trash2 size={16} style={{ color: "#f87171" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.deleteConfirmTitle}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{S.deleteConfirmDesc}</p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setDeletingChatId(null)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                onClick={() => { deleteChat(deletingChatId); setDeletingChatId(null); }}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "#ef4444", color: "#fff" }}
              >
                {S.deleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkDeletingChats && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setBulkDeletingChats(false)}
        >
          <div
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 320, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(239,68,68,0.15)" }}>
                <Trash2 size={16} style={{ color: "#f87171" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.deleteConfirmTitle}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{selectedChatIds.size} cuộc trò chuyện sẽ bị xóa vĩnh viễn.</p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setBulkDeletingChats(false)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                onClick={() => {
                  deleteChats(selectedChatIds);
                  setSelectedChatIds(new Set());
                  setBulkDeletingChats(false);
                  setChatSelectMode(false);
                }}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "#ef4444", color: "#fff" }}
              >
                {S.deleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {clearDataConfirmOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setClearDataConfirmOpen(false)}
        >
          <form
            onSubmit={(e) => { e.preventDefault(); handleConfirmClearData(); }}
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 340, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(239,68,68,0.15)" }}>
                <Trash2 size={16} style={{ color: "#f87171" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.clearDataConfirmTitle}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{S.clearDataConfirmDesc}</p>
              </div>
            </div>
            <input
              type="password"
              autoFocus
              value={clearDataPassword}
              onChange={(e) => { setClearDataPassword(e.target.value); setClearDataError(""); }}
              placeholder={S.clearDataPasswordPlaceholder}
              className="w-full text-[12.5px] rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
            />
            {clearDataError && (
              <p className="text-[11px] -mt-2" style={{ color: "#f87171" }}>{clearDataError}</p>
            )}
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setClearDataConfirmOpen(false)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={!clearDataPassword.trim() || clearDataVerifying}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{
                  background: clearDataPassword.trim() && !clearDataVerifying ? "#ef4444" : "rgba(239,68,68,0.3)",
                  color: "#fff",
                  cursor: clearDataPassword.trim() && !clearDataVerifying ? "pointer" : "not-allowed",
                }}
              >
                {S.clearDataConfirmBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {kbDeleteAction && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setKbDeleteAction(null)}
        >
          <form
            onSubmit={(e) => { e.preventDefault(); handleConfirmKbDelete(); }}
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 340, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(239,68,68,0.15)" }}>
                <Trash2 size={16} style={{ color: "#f87171" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.kbDeleteConfirmTitle}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{S.kbDeleteConfirmDesc}</p>
              </div>
            </div>
            <input
              type="password"
              autoFocus
              value={kbDeletePassword}
              onChange={(e) => { setKbDeletePassword(e.target.value); setKbDeleteError(""); }}
              placeholder={S.clearDataPasswordPlaceholder}
              className="w-full text-[12.5px] rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
            />
            {kbDeleteError && (
              <p className="text-[11px] -mt-2" style={{ color: "#f87171" }}>{kbDeleteError}</p>
            )}
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setKbDeleteAction(null)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={!kbDeletePassword.trim() || kbDeleteVerifying}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{
                  background: kbDeletePassword.trim() && !kbDeleteVerifying ? "#ef4444" : "rgba(239,68,68,0.3)",
                  color: "#fff",
                  cursor: kbDeletePassword.trim() && !kbDeleteVerifying ? "pointer" : "not-allowed",
                }}
              >
                {S.kbDeleteConfirmBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {addingFolder && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => { setAddingFolder(false); setNewFolderName(""); }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = newFolderName.trim();
              if (!name) return;
              if (!collections.some((c) => c.name === name) && !pendingFolders.includes(name)) {
                setPendingFolders((prev) => [...prev, name]);
                setExpandedFolders((prev) => new Set([...prev, name]));
              }
              setKbFilter(name);
              setAddingFolder(false);
              setNewFolderName("");
            }}
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 320, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(59,130,246,0.15)" }}>
                <FolderOpen size={16} style={{ color: "#93c5fd" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.newFolder}</p>
              </div>
            </div>
            <input
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { setAddingFolder(false); setNewFolderName(""); } }}
              placeholder={S.folderNamePrompt}
              className="w-full text-[12.5px] rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => { setAddingFolder(false); setNewFolderName(""); }}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={!newFolderName.trim()}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{
                  background: newFolderName.trim() ? "#3B82F6" : "rgba(59,130,246,0.3)",
                  color: "#fff",
                  cursor: newFolderName.trim() ? "pointer" : "not-allowed",
                }}
              >
                OK
              </button>
            </div>
          </form>
        </div>
      )}

      {renameRequestTarget && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => { setRenameRequestTarget(null); setRenameRequestNewName(""); }}
        >
          <form
            onSubmit={(e) => { e.preventDefault(); submitRenameRequest(); }}
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 340, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(59,130,246,0.15)" }}>
                <Send size={16} style={{ color: "#93c5fd" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.renameRequestTitle(renameRequestTarget.displayName)}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{S.renameRequestHint}</p>
              </div>
            </div>
            <input
              autoFocus
              value={renameRequestNewName}
              onChange={(e) => setRenameRequestNewName(e.target.value)}
              onFocus={(e) => e.target.select()}
              placeholder={S.newNamePlaceholder}
              className="w-full text-[12.5px] rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => { setRenameRequestTarget(null); setRenameRequestNewName(""); }}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={!renameRequestNewName.trim() || renameRequestSubmitting}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{
                  background: renameRequestNewName.trim() && !renameRequestSubmitting ? "#3B82F6" : "rgba(59,130,246,0.3)",
                  color: "#fff",
                  cursor: renameRequestNewName.trim() && !renameRequestSubmitting ? "pointer" : "not-allowed",
                }}
              >
                {S.sendRequestBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {renameRequestsOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setRenameRequestsOpen(false)}
        >
          <div
            className="rounded-2xl flex flex-col"
            style={{ width: 420, maxHeight: "70vh", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
              <div className="flex items-center gap-2">
                <Inbox size={14} style={{ color: "#3B82F6" }} />
                <h2 className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.pendingRequests}</h2>
              </div>
              <button onClick={() => setRenameRequestsOpen(false)} className="p-1 rounded hover:bg-white/5">
                <XIcon size={14} style={{ color: "#86868B" }} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto scrollbar-hide px-4 py-3 flex flex-col gap-2">
              {renameRequestsLoading ? (
                <p className="text-[11px] text-center py-4" style={{ color: "#86868B" }}>...</p>
              ) : renameRequests.length === 0 ? (
                <p className="text-[11px] text-center py-4" style={{ color: "#86868B" }}>{S.noRequests}</p>
              ) : (
                renameRequests.map((r) => (
                  <div key={r.id} className="rounded-xl p-3 flex flex-col gap-1.5" style={{ background: "rgba(255,255,255,0.03)" }}>
                    {r.request_type === "rename" ? (
                      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "#c7c7cc" }}>
                        <Pencil size={10} style={{ flexShrink: 0, color: "#86868B" }} />
                        <span className="truncate">{r.collection.split("/").pop()}</span>
                        <ArrowRight size={10} style={{ flexShrink: 0, color: "#86868B" }} />
                        <span className="truncate font-medium" style={{ color: "#f5f5f7" }}>{r.new_name}</span>
                      </div>
                    ) : r.request_type === "delete" ? (
                      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "#c7c7cc" }}>
                        <Trash2 size={10} style={{ flexShrink: 0, color: "#f87171" }} />
                        <span className="truncate">{r.document_id ? S.deleteDocRequest : S.deleteFolderRequest}</span>
                        <span className="truncate font-medium" style={{ color: "#f5f5f7" }}>{r.filename || r.collection.split("/").pop()}</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "#c7c7cc" }}>
                        <Plus size={10} style={{ flexShrink: 0, color: "#4ade80" }} />
                        <span className="truncate">{S.addDocRequest}</span>
                        <span className="truncate font-medium" style={{ color: "#f5f5f7" }}>{r.filename}</span>
                      </div>
                    )}
                    <p className="text-[9px]" style={{ color: "var(--muted-foreground)" }}>{r.collection}</p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px]" style={{ color: "#86868B" }}>{r.requester_email}</span>
                      {r.status === "pending" && (
                        <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: "#fbbf24" }}>
                          <Clock size={10} /> {S.pendingStatus}
                        </span>
                      )}
                      {r.status === "approved" && (
                        <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: "#4ade80" }}>
                          <CheckCircle size={10} /> {S.approvedStatus}
                        </span>
                      )}
                      {r.status === "rejected" && (
                        <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: "#f87171" }}>
                          <XIcon size={10} /> {S.rejectedStatus}
                        </span>
                      )}
                    </div>
                    {r.status === "rejected" && r.reason && (
                      <p className="text-[10px] italic" style={{ color: "#86868B" }}>{S.rejectReasonShown(r.reason)}</p>
                    )}
                    {r.status === "pending" && (r.request_type === "rename" ? canRenameFolders : canActOnCollection(r.collection)) && (
                      confirmingApproveId === r.id ? (
                        <div className="flex flex-col gap-1.5 mt-1 p-2 rounded-lg" style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)" }}>
                          <p className="text-[10px]" style={{ color: "#fca5a5" }}>
                            {S.confirmDeleteAll(r.collection.split("/").pop() || "")}
                          </p>
                          <div className="flex gap-2">
                            <button
                              onClick={() => { setConfirmingApproveId(null); approveKbRequestAction(r.id); }}
                              className="flex-1 px-2 py-1 rounded-lg text-[10px] font-medium"
                              style={{ background: "rgba(239,68,68,0.2)", color: "#f87171", border: "1px solid rgba(239,68,68,0.4)" }}
                            >
                              {S.confirmDeleteAllBtn}
                            </button>
                            <button
                              onClick={() => setConfirmingApproveId(null)}
                              className="flex-1 px-2 py-1 rounded-lg text-[10px] font-medium"
                              style={{ color: "#86868B", border: "1px solid rgba(255,255,255,0.1)" }}
                            >
                              {S.cancelBtn}
                            </button>
                          </div>
                        </div>
                      ) : (
                      <div className="flex gap-2 mt-1">
                        <button
                          onClick={() => {
                            if (r.request_type === "delete" && !r.document_id) { setConfirmingApproveId(r.id); return; }
                            approveKbRequestAction(r.id);
                          }}
                          className="flex-1 px-2 py-1 rounded-lg text-[10px] font-medium"
                          style={{ background: "rgba(74,222,128,0.15)", color: "#4ade80", border: "1px solid rgba(74,222,128,0.3)" }}
                        >
                          {S.approveBtn}
                        </button>
                        <button
                          onClick={() => { setRejectingRequestId(r.id); setRejectReason(""); }}
                          className="flex-1 px-2 py-1 rounded-lg text-[10px] font-medium"
                          style={{ background: "rgba(239,68,68,0.15)", color: "#f87171", border: "1px solid rgba(239,68,68,0.3)" }}
                        >
                          {S.rejectBtn}
                        </button>
                      </div>
                      )
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {rejectingRequestId && (
        <div
          className="fixed inset-0 z-[210] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setRejectingRequestId(null)}
        >
          <form
            onSubmit={(e) => { e.preventDefault(); rejectKbRequestAction(); }}
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 320, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.rejectReasonLabel}</p>
            <input
              autoFocus
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={S.reasonPlaceholder}
              className="w-full text-[12.5px] rounded-xl px-3.5 py-2.5 outline-none"
              style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
            />
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setRejectingRequestId(null)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={!rejectReason.trim()}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{
                  background: rejectReason.trim() ? "#ef4444" : "rgba(239,68,68,0.3)",
                  color: "#fff",
                  cursor: rejectReason.trim() ? "pointer" : "not-allowed",
                }}
              >
                {S.rejectBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {userMgmtOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setUserMgmtOpen(false)}
        >
          <div
            className="rounded-2xl p-5 flex flex-col gap-4 overflow-y-auto scrollbar-thin"
            style={{ width: 520, maxWidth: "94vw", maxHeight: "86vh", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Users size={16} style={{ color: "#93c5fd" }} />
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.userMgmtTitle}</p>
              </div>
              <button onClick={() => setUserMgmtOpen(false)} style={{ color: "#86868B" }}>
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-col gap-1.5 shrink-0 overflow-y-auto scrollbar-thin" style={{ maxHeight: 260 }}>
              {userListLoading ? (
                <p className="text-[11px] text-center py-4" style={{ color: "#86868B" }}>...</p>
              ) : userList.map((u) => {
                const isExpired = !!u.expires_at && u.expires_at < Date.now() / 1000;
                const expiryDateStr = u.expires_at ? new Date(u.expires_at * 1000).toISOString().slice(0, 10) : "";
                return (
                <div
                  key={u.id}
                  className="flex flex-col gap-1.5 px-3 py-2 rounded-xl"
                  style={{ background: "rgba(255,255,255,0.03)" }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium truncate" style={{ color: "#f5f5f7" }}>
                        {u.email}
                        {u.id === currentUser?.id && <span style={{ color: "#86868B" }}> · {S.userMgmtYouLabel}</span>}
                      </p>
                      <p className="text-[10px] capitalize" style={{ color: "#86868B" }}>
                        {u.role === "admin" ? S.userMgmtRoleAdmin : S.userMgmtRoleUser}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await fetch(`/auth/users/${u.id}/reset-code`, { method: "POST" });
                            const data = await res.json().catch(() => ({}));
                            if (!res.ok) {
                              setUserMgmtError(res.status === 429 ? S.resetTooMany : S.resetCodeFailed);
                              return;
                            }
                            setResetCodeInfo({ email: data.email || u.email, code: data.code, expiresAt: data.expires_at });
                          } catch {
                            setUserMgmtError(S.resetCodeFailed);
                          }
                        }}
                        className="px-2 py-1 text-[10px]"
                        style={{ color: "var(--text-secondary)", borderRadius: "var(--radius-control)" }}
                        title={S.generateResetCode}
                      >
                        {S.generateResetCode}
                      </button>
                      {u.id !== currentUser?.id && (
                        <button
                          onClick={() => setDeletingUserId(u.id)}
                          className="p-1.5 rounded-lg transition-colors shrink-0"
                          style={{ color: "#86868B" }}
                          aria-label={S.deleteBtn}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {u.role === "admin" ? (
                      // Admin already has full access regardless of department, showing
                      // an editable dropdown next to the "Admin" label looked like two
                      // conflicting roles. Department is informational only here.
                      <span
                        className="text-[10px] rounded-lg px-2 py-1.5 shrink-0 text-center"
                        style={{ width: 128, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)", color: "#86868B" }}
                        title={S.adminNoDept}
                      >
                        {u.department ? departmentLabel(u.department) : S.userMgmtNoDepartment}
                      </span>
                    ) : (
                      <>
                        <select
                          value={u.department || ""}
                          onChange={(e) => handleUpdateUserDepartment(u.id, e.target.value)}
                          className="text-[10px] rounded-lg px-2 py-1.5 outline-none shrink-0"
                          style={{ width: 128, background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#c7c7cc" }}
                        >
                          <option value="" style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{S.userMgmtNoDepartment}</option>
                          {DEPARTMENT_OPTIONS.map((d) => <option key={d.value} value={d.value} style={{ background: "#1c1c1e", color: "#c7c7cc" }}>{d.label}</option>)}
                        </select>
                        {u.department && (
                          <label
                            className="flex items-center gap-1 text-[9px] shrink-0 cursor-pointer"
                            style={{ color: u.is_department_head ? "#93c5fd" : "#86868B" }}
                            title={S.deptHeadTitle}
                          >
                            <input
                              type="checkbox"
                              checked={!!u.is_department_head}
                              onChange={(e) => handleToggleDeptHead(u.id, e.target.checked)}
                              style={{ accentColor: "#3B82F6" }}
                            />
                            TP
                          </label>
                        )}
                      </>
                    )}
                    <input
                      type="date"
                      value={expiryDateStr}
                      onChange={(e) => handleUpdateUserExpiry(u.id, e.target.value)}
                      title={S.userMgmtExpiryLabel}
                      className="text-[10px] rounded-lg px-2 py-1.5 outline-none shrink-0"
                      style={{
                        background: "rgba(255,255,255,0.05)",
                        border: `1px solid ${isExpired ? "rgba(248,113,113,0.4)" : "rgba(255,255,255,0.1)"}`,
                        color: isExpired ? "#f87171" : "#c7c7cc",
                        colorScheme: "dark",
                      }}
                    />
                    {u.expires_at && (
                      <button
                        onClick={() => handleUpdateUserExpiry(u.id, "")}
                        title={S.userMgmtExpiryClearTitle}
                        className="text-[9px] shrink-0"
                        style={{ color: "#86868B" }}
                      >
                        <XIcon size={11} />
                      </button>
                    )}
                    {isExpired && (
                      <span className="text-[9px] font-medium shrink-0" style={{ color: "#f87171" }}>
                        {S.userMgmtExpiryExpired}
                      </span>
                    )}
                  </div>
                </div>
              );})}
            </div>

            <form onSubmit={handleCreateUser} autoComplete="off" className="flex flex-col gap-2 pt-2" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
              <input
                type="email"
                name="new-employee-email"
                autoComplete="off"
                value={newUserEmail}
                onChange={(e) => setNewUserEmail(e.target.value)}
                placeholder={S.loginEmailPlaceholder}
                className="w-full text-[12px] rounded-lg px-3 py-2 outline-none"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
              />
              <input
                type="password"
                name="new-employee-password"
                autoComplete="new-password"
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                placeholder={S.loginPasswordPlaceholder}
                className="w-full text-[12px] rounded-lg px-3 py-2 outline-none"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as "user" | "admin")}
                  className="w-full min-w-0 text-[12px] rounded-lg px-3 py-2 outline-none"
                  style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
                >
                  <option value="user" style={{ background: "#1c1c1e", color: "#F5F5F7" }}>{S.userMgmtRoleUser}</option>
                  <option value="admin" style={{ background: "#1c1c1e", color: "#F5F5F7" }}>{S.userMgmtRoleAdmin}</option>
                </select>
                <select
                  value={newUserDepartment}
                  onChange={(e) => setNewUserDepartment(e.target.value)}
                  className="w-full min-w-0 text-[12px] rounded-lg px-3 py-2 outline-none"
                  style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7" }}
                >
                  <option value="" style={{ background: "#1c1c1e", color: "#F5F5F7" }}>{S.userMgmtNoDepartment}</option>
                  {DEPARTMENT_OPTIONS.map((d) => <option key={d.value} value={d.value} style={{ background: "#1c1c1e", color: "#F5F5F7" }}>{d.label}</option>)}
                </select>
              </div>
              {newUserRole === "user" && newUserDepartment && (
                <label className="flex items-center gap-1.5 text-[11px] cursor-pointer" style={{ color: "#c7c7cc" }}>
                  <input
                    type="checkbox"
                    checked={newUserIsDeptHead}
                    onChange={(e) => setNewUserIsDeptHead(e.target.checked)}
                    style={{ accentColor: "#3B82F6" }}
                  />
                  {S.deptHeadCheckbox}
                </label>
              )}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] shrink-0" style={{ color: "#86868B" }}>{S.userMgmtExpiryLabel}:</span>
                <input
                  type="date"
                  value={newUserExpiry}
                  onChange={(e) => setNewUserExpiry(e.target.value)}
                  className="text-[12px] rounded-lg px-3 py-1.5 outline-none"
                  style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F5F7", colorScheme: "dark" }}
                />
                <span className="text-[10px]" style={{ color: "var(--muted-foreground)" }}>({S.userMgmtExpiryNone})</span>
              </div>
              {userMgmtError && (
                <p className="text-[11px]" style={{ color: "#f87171" }}>{userMgmtError}</p>
              )}
              <button
                type="submit"
                disabled={!newUserEmail.trim() || !newUserPassword || creatingUser}
                className="w-full py-2 rounded-lg text-[12px] font-semibold transition-opacity"
                style={{
                  background: newUserEmail.trim() && newUserPassword && !creatingUser ? "var(--primary)" : "rgba(255,255,255,0.06)",
                  color: newUserEmail.trim() && newUserPassword && !creatingUser ? "#fff" : "rgba(134,134,139,0.4)",
                  cursor: newUserEmail.trim() && newUserPassword && !creatingUser ? "pointer" : "not-allowed",
                }}
              >
                {S.userMgmtAddBtn}
              </button>
            </form>
            <AdminAccountTools labels={S} />
          </div>
        </div>
      )}

      {changePasswordOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center ui-dialog-backdrop" onClick={() => setChangePasswordOpen(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            <ChangePasswordScreen
              labels={S}
              onCancel={() => setChangePasswordOpen(false)}
              onChanged={(token, user) => {
                onPasswordChanged(token, user);
                setChangePasswordOpen(false);
                addToast(S.changePasswordSuccess, "success");
              }}
            />
          </div>
        </div>
      )}

      {sessionsOpen && (
        <SessionsPanel
          labels={S}
          locale={uiLang === "vi" ? "vi-VN" : uiLang === "zh" ? "zh-CN" : uiLang === "ja" ? "ja-JP" : "en-US"}
          onClose={() => setSessionsOpen(false)}
          onSignedOut={onLogout}
        />
      )}

      {resetCodeInfo && (
        <ResetCodeDialog
          email={resetCodeInfo.email}
          code={resetCodeInfo.code}
          expiresAt={resetCodeInfo.expiresAt}
          labels={S}
          locale={uiLang === "vi" ? "vi-VN" : uiLang === "zh" ? "zh-CN" : uiLang === "ja" ? "ja-JP" : "en-US"}
          onClose={() => setResetCodeInfo(null)}
        />
      )}

      {auditOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setAuditOpen(false)}
        >
          <div
            className="rounded-2xl flex flex-col"
            style={{ width: 720, maxHeight: "85vh", background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 shrink-0" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
              <p className="text-[14px] font-semibold" style={{ color: "#f5f5f7" }}>{S.auditTitle}</p>
              <button onClick={() => setAuditOpen(false)} className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ color: "#86868B" }}>
                <X size={14} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto scrollbar-thin px-5 py-4">
              {auditLoading && !auditSummary ? (
                <p className="text-[12px]" style={{ color: "#86868B" }}>...</p>
              ) : !auditSummary || auditSummary.total_queries === 0 ? (
                <p className="text-[12px]" style={{ color: "#86868B" }}>{S.auditNoData}</p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2 mb-5">
                    <div className="rounded-xl p-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <p className="text-[10px] mb-1" style={{ color: "#86868B" }}>{S.auditTotalQueries}</p>
                      <p className="text-[18px] font-semibold" style={{ color: "#f5f5f7" }}>{auditSummary.total_queries}</p>
                    </div>
                    <div className="rounded-xl p-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <p className="text-[10px] mb-1" style={{ color: "#86868B" }}>{S.auditAvgLatency}</p>
                      <p className="text-[18px] font-semibold" style={{ color: "#f5f5f7" }}>{auditSummary.avg_latency_ms}ms</p>
                    </div>
                    <div className="rounded-xl p-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <p className="text-[10px] mb-1" style={{ color: "#86868B" }}>{S.auditErrors}</p>
                      <p className="text-[18px] font-semibold" style={{ color: auditSummary.error_count > 0 ? "#f87171" : "#f5f5f7" }}>{auditSummary.error_count}</p>
                    </div>
                  </div>

                  <p className="text-[11px] font-medium uppercase tracking-widest mb-2" style={{ color: "#86868B" }}>{S.auditByModel}</p>
                  <div className="flex flex-col gap-1 mb-5">
                    {Object.entries(auditSummary.by_model).map(([model, stats]) => (
                      <div key={model} className="flex items-center justify-between px-3 py-1.5 rounded-lg text-[11px]" style={{ background: "rgba(255,255,255,0.03)", color: "#c7c7cc" }}>
                        <span>{model}</span>
                        <span style={{ color: "#86868B" }}>{stats.count} · {stats.avg_latency_ms}ms{stats.errors > 0 ? ` · ${stats.errors} err` : ""}</span>
                      </div>
                    ))}
                  </div>

                  <p className="text-[11px] font-medium uppercase tracking-widest mb-2" style={{ color: "#86868B" }}>{S.auditByUser}</p>
                  <div className="flex flex-col gap-1 mb-5">
                    {Object.entries(auditSummary.by_user).map(([email, count]) => (
                      <button
                        key={email}
                        onClick={() => { setAuditFilterUser(email); loadAudit(email); }}
                        className="flex items-center justify-between px-3 py-1.5 rounded-lg text-[11px] text-left transition-colors"
                        style={{ background: auditFilterUser === email ? "rgba(59,130,246,0.15)" : "rgba(255,255,255,0.03)", color: auditFilterUser === email ? "#93c5fd" : "#c7c7cc" }}
                      >
                        <span>{email}</span>
                        <span style={{ color: "#86868B" }}>{count}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between mb-2">
                    <p className="text-[11px] font-medium uppercase tracking-widest" style={{ color: "#86868B" }}>{S.auditLogHeading}</p>
                    {auditFilterUser && (
                      <button onClick={() => { setAuditFilterUser(""); loadAudit(); }} className="text-[10px]" style={{ color: "#93c5fd" }}>
                        ✕ {auditFilterUser}
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {auditRows.map((row, i) => (
                      <div key={i} className="rounded-lg p-2.5 text-[11px]" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                        <div className="flex items-center justify-between mb-1">
                          <span style={{ color: "#93c5fd" }}>{row.user_email || "?"}</span>
                          <span style={{ color: "var(--muted-foreground)", fontSize: 10 }}>{new Date(row.ts * 1000).toLocaleString()}</span>
                        </div>
                        <p className="truncate" style={{ color: "#d1d1d6" }} title={row.question || ""}>{row.question || ", "}</p>
                        <div className="flex items-center gap-2 mt-1" style={{ color: "#86868B", fontSize: 10 }}>
                          <span>{row.model}</span>
                          {row.document_ids.length > 0 && <span>· {S.auditDocsCount(row.document_ids.length)}</span>}
                          {typeof row.latency_ms === "number" && <span>· {(row.latency_ms / 1000).toFixed(1)}s</span>}
                          {!row.success && <span style={{ color: "#f87171" }}>· error</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {deletingUserId && (
        <div
          className="fixed inset-0 z-[210] flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.65)", backdropFilter: "blur(4px)" }}
          onClick={() => setDeletingUserId(null)}
        >
          <div
            className="rounded-2xl p-5 flex flex-col gap-4"
            style={{ width: 320, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 24px 64px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(239,68,68,0.15)" }}>
                <Trash2 size={16} style={{ color: "#f87171" }} />
              </div>
              <div>
                <p className="text-[13px] font-semibold" style={{ color: "#f5f5f7" }}>{S.userMgmtDeleteConfirmTitle}</p>
                <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "#86868B" }}>{S.userMgmtDeleteConfirmDesc}</p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setDeletingUserId(null)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "rgba(255,255,255,0.06)", color: "#c7c7cc" }}
              >
                {S.cancelBtn}
              </button>
              <button
                onClick={() => handleDeleteUser(deletingUserId)}
                className="px-4 py-2 rounded-xl text-[12px] font-medium transition-opacity"
                style={{ background: "#ef4444", color: "#fff" }}
              >
                {S.deleteBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} uiLang={uiLang} />

      <style>{`
        .animate-pop-in { animation: reveal-in var(--motion-reveal) var(--ease-enter) both; }
      `}</style>
    </div>
  );
}
