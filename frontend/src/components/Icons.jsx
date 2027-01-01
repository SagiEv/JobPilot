import React from 'react';

const iconProps = (size = 14, className = '', style = {}) => ({
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    className: className ? `jp-icon ${className}` : 'jp-icon',
    style: { flexShrink: 0, display: 'inline-block', verticalAlign: 'middle', ...style },
});

export const TrashIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <polyline points="3 6 5 6 21 6" />
        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
        <path d="M10 11v6" />
        <path d="M14 11v6" />
        <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
);

export const EditIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
);

export const StarIcon = ({ size = 14, filled = false, className = '', style }) => (
    <svg {...iconProps(size, className, style)} fill={filled ? 'currentColor' : 'none'}>
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
);

export const EyeIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
    </svg>
);

export const BuildingIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <rect x="4" y="2" width="16" height="20" rx="2" ry="2" />
        <path d="M9 22v-4h6v4" />
        <line x1="8" y1="6" x2="8.01" y2="6" />
        <line x1="16" y1="6" x2="16.01" y2="6" />
        <line x1="12" y1="6" x2="12.01" y2="6" />
        <line x1="12" y1="10" x2="12.01" y2="10" />
        <line x1="12" y1="14" x2="12.01" y2="14" />
        <line x1="16" y1="10" x2="16.01" y2="10" />
        <line x1="16" y1="14" x2="16.01" y2="14" />
        <line x1="8" y1="10" x2="8.01" y2="10" />
        <line x1="8" y1="14" x2="8.01" y2="14" />
    </svg>
);

export const ClockIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
    </svg>
);

export const FileTextIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
        <line x1="10" y1="9" x2="8" y2="9" />
    </svg>
);

export const UserIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
    </svg>
);

export const UsersIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
);

export const MapPinIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
        <circle cx="12" cy="10" r="3" />
    </svg>
);

export const TargetIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="12" r="6" />
        <circle cx="12" cy="12" r="2" />
    </svg>
);

export const AlertTriangleIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
);

export const ZapIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
);

export const LockIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
);

export const DownloadIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
);

export const RefreshIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <polyline points="23 4 23 10 17 10" />
        <polyline points="1 20 1 14 7 14" />
        <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
);

export const HourglassIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M5 22h14" />
        <path d="M5 2h14" />
        <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" />
        <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />
    </svg>
);

export const TrendingUpIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
        <polyline points="17 6 23 6 23 12" />
    </svg>
);

export const TrendingDownIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <polyline points="23 18 13.5 8.5 8.5 13.5 1 6" />
        <polyline points="17 18 23 18 23 12" />
    </svg>
);

export const AwardIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <circle cx="12" cy="8" r="7" />
        <polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88" />
    </svg>
);

export const TrophyIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M4 22h16" />
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2z" />
    </svg>
);

export const MicIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
);

export const OctagonXIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
        <line x1="15" y1="9" x2="9" y2="15" />
        <line x1="9" y1="9" x2="15" y2="15" />
    </svg>
);

export const GhostIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M9 10h.01" />
        <path d="M15 10h.01" />
        <path d="M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z" />
    </svg>
);

export const XCircleIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <circle cx="12" cy="12" r="10" />
        <line x1="15" y1="9" x2="9" y2="15" />
        <line x1="9" y1="9" x2="15" y2="15" />
    </svg>
);

export const RocketIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" />
        <path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
        <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0" />
        <path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />
    </svg>
);

export const SparklesIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
        <path d="M5 3v4" />
        <path d="M19 17v4" />
        <path d="M3 5h4" />
        <path d="M17 19h4" />
    </svg>
);

export const SearchIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
);

export const ClipboardIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
        <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
    </svg>
);

export const PhoneIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
);

export const LaptopIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <rect x="3" y="4" width="18" height="12" rx="2" ry="2" />
        <line x1="2" y1="20" x2="22" y2="20" />
    </svg>
);

export const UndoIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <polyline points="9 14 4 9 9 4" />
        <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
    </svg>
);

export const ArrowLeftIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <line x1="19" y1="12" x2="5" y2="12" />
        <polyline points="12 19 5 12 12 5" />
    </svg>
);

export const ArrowLeftRightIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <polyline points="17 2 21 6 17 10" />
        <path d="M3 6h18" />
        <polyline points="7 22 3 18 7 14" />
        <path d="M21 18H3" />
    </svg>
);

export const BarChartIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <line x1="18" y1="20" x2="18" y2="10" />
        <line x1="12" y1="20" x2="12" y2="4" />
        <line x1="6" y1="20" x2="6" y2="14" />
    </svg>
);

export const CheckIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <polyline points="20 6 9 17 4 12" />
    </svg>
);

export const ExternalLinkIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
);

export const ListIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <line x1="8" y1="6" x2="21" y2="6" />
        <line x1="8" y1="12" x2="21" y2="12" />
        <line x1="8" y1="18" x2="21" y2="18" />
        <line x1="3" y1="6" x2="3.01" y2="6" />
        <line x1="3" y1="12" x2="3.01" y2="12" />
        <line x1="3" y1="18" x2="3.01" y2="18" />
    </svg>
);

export const GridIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
);

export const ChromeWebStoreIcon = ({ size = 16, className = '', style }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className ? `jp-icon ${className}` : 'jp-icon'}
        style={{ flexShrink: 0, display: 'inline-block', verticalAlign: 'middle', ...style }}
    >
        {/* Shopping bag body */}
        <path
            d="M4.2 5.5A1.7 1.7 0 0 1 5.9 3.8h12.2a1.7 1.7 0 0 1 1.7 1.7v12.8a2.2 2.2 0 0 1-2.2 2.2H6.4a2.2 2.2 0 0 1-2.2-2.2V5.5Z"
            fill="#ffffff"
        />
        {/* Bag handle cutout */}
        <rect x="9.1" y="5.6" width="5.8" height="1.5" rx="0.75" fill="#1a73e8" opacity="0.28" />
        {/* Chrome emblem segments */}
        <clipPath id="cws-bag-clip">
            <path d="M4.2 5.5A1.7 1.7 0 0 1 5.9 3.8h12.2a1.7 1.7 0 0 1 1.7 1.7v12.8a2.2 2.2 0 0 1-2.2 2.2H6.4a2.2 2.2 0 0 1-2.2-2.2V5.5Z" />
        </clipPath>
        <g clipPath="url(#cws-bag-clip)">
            {/* Red top */}
            <path d="M12 10.6h6.4a6.4 6.4 0 0 0-11.95-2.1L9.4 13.6A2.9 2.9 0 0 1 12 10.6Z" fill="#ea4335" />
            {/* Green left/bottom */}
            <path d="M6.45 8.5a6.4 6.4 0 0 0 4.65 11.4l2.9-5.02a2.9 2.9 0 0 1-4.6-1.28L6.45 8.5Z" fill="#34a853" />
            {/* Yellow right/bottom */}
            <path d="M12 10.6a2.9 2.9 0 0 1 2 5l-2.9 4.3a6.4 6.4 0 0 0 7.3-9.3H12Z" fill="#fbbc04" />
            {/* Center white ring & blue dot */}
            <circle cx="12" cy="13.5" r="2.8" fill="#ffffff" />
            <circle cx="12" cy="13.5" r="2.05" fill="#1a73e8" />
        </g>
    </svg>
);

export const BriefcaseIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
        <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
    </svg>
);

export const LightbulbIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M9 18h6" />
        <path d="M10 22h4" />
        <path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" />
    </svg>
);

export const RadarIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <path d="M19.07 4.93A10 10 0 0 0 6.99 3.34" />
        <path d="M4 6h.01" />
        <path d="M2.29 9.62A10 10 0 1 0 21.31 8.35" />
        <path d="M16.24 7.76A6 6 0 1 0 8.23 16.67" />
        <path d="M12 18h.01" />
        <path d="M17.99 11.66A6 6 0 0 1 15.77 16.67" />
        <circle cx="12" cy="12" r="2" />
        <path d="m13.41 10.59 5.66-5.66" />
    </svg>
);

export const SettingsIcon = ({ size = 14, className = '', style }) => (
    <svg {...iconProps(size, className, style)}>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
);
