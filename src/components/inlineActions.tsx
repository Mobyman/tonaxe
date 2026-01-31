import { Icon, type IconData } from '@gravity-ui/uikit';
import { CircleLink, Code, FolderTree, Layers, PersonMagnifier, Timeline } from '@gravity-ui/icons';

import { buildToolUrl } from '../lib/toolLinks';
import type { InlineLink } from './InlineLinks';

const icon = (data: IconData) => <Icon data={data} size={14} />;

export const inlineIcons = {
  address: icon(CircleLink),
  account: icon(PersonMagnifier),
  boc: icon(Code),
  trace: icon(Timeline),
  block: icon(Layers),
  storage: icon(FolderTree),
};

type AddressLinkOptions = {
  iconOnly?: boolean;
  includeAddress?: boolean;
  includeAccount?: boolean;
  accountParams?: Record<string, string | undefined>;
};

export function buildAddressLinks(address?: string, options: AddressLinkOptions = {}) {
  if (!address) return [] as InlineLink[];
  const iconOnly = options.iconOnly ?? true;
  const links: InlineLink[] = [];
  if (options.includeAddress ?? true) {
    links.push({
      label: 'Address tool',
      href: buildToolUrl('address', { address }),
      icon: inlineIcons.address,
      iconOnly,
    });
  }
  if (options.includeAccount ?? true) {
    links.push({
      label: 'Account explorer',
      href: buildToolUrl('account-explorer', {
        address,
        ...(options.accountParams ?? {}),
      }),
      icon: inlineIcons.account,
      iconOnly,
    });
  }
  return links;
}

export function buildAccountExplorerLink(
  address: string,
  params?: Record<string, string | undefined>,
  iconOnly = true,
) {
  const link: InlineLink = {
    label: 'Account explorer',
    href: buildToolUrl('account-explorer', { address, ...(params ?? {}) }),
    icon: inlineIcons.account,
    iconOnly,
  };
  return link;
}

export function buildAddressToolLink(address: string, iconOnly = true) {
  const link: InlineLink = {
    label: 'Address tool',
    href: buildToolUrl('address', { address }),
    icon: inlineIcons.address,
    iconOnly,
  };
  return link;
}

export function buildBocAction(
  onClick: () => void,
  iconOnly = true,
  label = 'BOC',
  disabled = false,
) {
  const link: InlineLink = {
    label,
    onClick,
    icon: inlineIcons.boc,
    iconOnly,
    disabled,
  };
  return link;
}

export function buildTraceAction(onClick: () => void, iconOnly = true, label = 'Trace') {
  const link: InlineLink = {
    label,
    onClick,
    icon: inlineIcons.trace,
    iconOnly,
  };
  return link;
}

export function buildBlockProofAction(onClick: () => void, iconOnly = true, label = 'Block proofs') {
  const link: InlineLink = {
    label,
    onClick,
    icon: inlineIcons.block,
    iconOnly,
  };
  return link;
}

export function buildStorageAction(
  href: string,
  iconOnly = true,
  label = 'Storage',
  disabled = false,
): InlineLink {
  return {
    label,
    href,
    icon: inlineIcons.storage,
    iconOnly,
    disabled,
  };
}
