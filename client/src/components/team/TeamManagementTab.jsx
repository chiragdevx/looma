import React, { useState, useEffect, useCallback } from 'react';
import { 
  Users, 
  UserPlus, 
  Shield, 
  ShieldCheck, 
  Briefcase, 
  Eye, 
  Copy, 
  Check, 
  Trash2, 
  Clock, 
  Mail, 
  RefreshCw, 
  AlertCircle,
  X,
  ExternalLink,
  ChevronDown,
  KeyRound,
  Wand2
} from 'lucide-react';
import { api } from '../../utils/api';
import SectionCard from '../ui/SectionCard';

const ROLE_DEFINITIONS = [
  {
    id: 'admin',
    label: 'Admin',
    icon: ShieldCheck,
    color: 'purple',
    badgeClass: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20',
    description: 'Full workspace authority. Manage team members, invite users, update roles, configure store connections, and edit financial economics.',
    permissions: [
      'Invite & manage team members',
      'Change user roles & permissions',
      'Manage store credentials & connections',
      'Edit Landed COGS & GST Slabs',
      'Edit Delivery Rates & manual rules',
      'View all financial ledgers & reports'
    ]
  },
  {
    id: 'manager',
    label: 'Manager',
    icon: Briefcase,
    color: 'sky',
    badgeClass: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20',
    description: 'Operational authority. Edit product economics, delivery rates, manual overhead expenses, trigger syncs, and analyze P&L.',
    permissions: [
      'Edit Landed COGS & GST Slabs',
      'Edit Delivery Rates & overrides',
      'Record operating overhead expenses',
      'Trigger data syncs across channels',
      'View all financial ledgers & reports',
      'Restricted: Cannot manage team members or API credentials'
    ]
  },
  {
    id: 'basic_access',
    label: 'Basic Access',
    icon: Eye,
    color: 'slate',
    badgeClass: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/20',
    description: 'Read-only access. View all dashboards, P&L intelligence, delivery engine, and reports. Zero mutations.',
    permissions: [
      'View Executive Command Center',
      'View Projected & Actuals P&L',
      'View Delivery Rate Engine',
      'View Channel Analytics (Shopify, Shiprocket, Meta)',
      'Export reports & audit ledgers',
      'Restricted: Read-only, cannot modify any settings or data'
    ]
  }
];

export default function TeamManagementTab({ currentUser, showToast }) {
  const [members, setMembers] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Invite Modal State
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('manager');
  const [isInviting, setIsInviting] = useState(false);
  const [createdInvite, setCreatedInvite] = useState(null);

  // Add user manually (email + temporary password)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addForm, setAddForm] = useState({ name: '', email: '', password: '', role: 'manager' });
  const [isAdding, setIsAdding] = useState(false);
  const [addedUser, setAddedUser] = useState(null);

  // Copied link animation state
  const [copiedToken, setCopiedToken] = useState(null);

  // Confirmation modal state
  const [memberToRemove, setMemberToRemove] = useState(null);
  const [isRemoving, setIsRemoving] = useState(false);

  // Check if current user is admin in this workspace
  const userRole = String(currentUser?.role || currentUser?.tenantRole || '').toLowerCase();
  const isAdmin = userRole === 'admin' || userRole === 'owner';

  const loadTeamData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const membersRes = await api.getTeamMembers();
      setMembers(Array.isArray(membersRes) ? membersRes : (membersRes?.data || []));

      if (isAdmin) {
        const invitesRes = await api.getTeamInvitations();
        setInvitations(Array.isArray(invitesRes) ? invitesRes : (invitesRes?.data || []));
      }
    } catch (err) {
      console.error('Failed to load team data:', err);
      setError(err.message || 'Failed to load team members.');
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadTeamData();
  }, [loadTeamData]);

  const handleCreateInvite = async (e) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;

    setIsInviting(true);
    try {
      const res = await api.createTeamInvitation({
        email: inviteEmail.trim(),
        role: inviteRole
      });
      const inviteData = res?.data || res;
      setCreatedInvite(inviteData);
      setInviteEmail('');
      if (showToast) showToast(`Invitation created for ${inviteData.email}!`);
      await loadTeamData();
    } catch (err) {
      if (showToast) showToast(err.message || 'Failed to create invitation', 'error');
    } finally {
      setIsInviting(false);
    }
  };

  const generateTemporaryPassword = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = crypto.getRandomValues(new Uint32Array(14));
    const password = Array.from(bytes, value => alphabet[value % alphabet.length]).join('');
    setAddForm(form => ({ ...form, password }));
  };

  const handleAddMember = async (e) => {
    e.preventDefault();
    setIsAdding(true);
    try {
      const res = await api.addTeamMember({
        name: addForm.name.trim(),
        email: addForm.email.trim(),
        password: addForm.password,
        role: addForm.role
      });
      const result = res?.data || res;
      setAddedUser({ ...result, password: result.created ? addForm.password : null });
      if (showToast) showToast(result.created ? `Created account for ${result.email}` : `Added existing account ${result.email} to the workspace`);
      await loadTeamData();
    } catch (err) {
      if (showToast) showToast(err.message || 'Failed to add user', 'error');
    } finally {
      setIsAdding(false);
    }
  };

  const handleRevokeInvite = async (invitationId) => {
    try {
      await api.revokeTeamInvitation(invitationId);
      if (showToast) showToast('Invitation revoked successfully');
      setInvitations(prev => prev.filter(i => i.id !== invitationId));
    } catch (err) {
      if (showToast) showToast(err.message || 'Failed to revoke invitation', 'error');
    }
  };

  const handleRoleChange = async (userId, newRole) => {
    try {
      await api.updateMemberRole(userId, newRole);
      if (showToast) showToast('Member role updated successfully');
      setMembers(prev => prev.map(m => m.id === userId ? { ...m, role: newRole } : m));
    } catch (err) {
      if (showToast) showToast(err.message || 'Failed to update role', 'error');
    }
  };

  const handleConfirmRemove = async () => {
    if (!memberToRemove) return;
    setIsRemoving(true);
    try {
      await api.removeTeamMember(memberToRemove.id);
      if (showToast) showToast(`Removed ${memberToRemove.name || memberToRemove.email} from workspace`);
      setMembers(prev => prev.filter(m => m.id !== memberToRemove.id));
      setMemberToRemove(null);
    } catch (err) {
      if (showToast) showToast(err.message || 'Failed to remove member', 'error');
    } finally {
      setIsRemoving(false);
    }
  };

  const copyToClipboard = (text, tokenKey) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedToken(tokenKey);
      setTimeout(() => setCopiedToken(null), 2000);
      if (showToast) showToast('Invite link copied to clipboard!');
    });
  };

  const getRoleConfig = (roleKey) => {
    const cleanKey = String(roleKey || 'basic_access').toLowerCase();
    return ROLE_DEFINITIONS.find(r => r.id === cleanKey) || ROLE_DEFINITIONS[2];
  };

  return (
    <div className="space-y-6">
      
      {/* Header Controls */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h3 className="text-sm font-display font-extrabold text-[var(--text-primary)]">
            Workspace Team & Role-Based Access
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Manage who has access to this workspace and control operational vs. administrative permissions
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadTeamData}
            disabled={isLoading}
            className="p-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] active:scale-[0.97] transition-all"
            title="Refresh Team Members"
            aria-label="Refresh Team Members"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>

          {isAdmin && (
            <button
              onClick={() => {
                setAddedUser(null);
                setAddForm({ name: '', email: '', password: '', role: 'manager' });
                setIsAddModalOpen(true);
              }}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] text-xs font-bold hover:bg-[var(--hover)] active:scale-[0.97] transition-all"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Add User Manually</span>
            </button>
          )}

          {isAdmin && (
            <button
              onClick={() => {
                setCreatedInvite(null);
                setInviteEmail('');
                setInviteRole('manager');
                setIsInviteModalOpen(true);
              }}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:brightness-105 active:scale-[0.97] transition-all shadow-sm"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Invite Team Member</span>
            </button>
          )}
        </div>
      </div>

      {/* Role Capabilities Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {ROLE_DEFINITIONS.map(role => {
          const Icon = role.icon;
          return (
            <div 
              key={role.id}
              className="p-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xs space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className={`p-1.5 rounded-lg ${role.badgeClass}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="font-bold text-xs text-[var(--text-primary)] font-display">
                    {role.label}
                  </span>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${role.badgeClass}`}>
                  {members.filter(m => m.role === role.id).length} Active
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                {role.description}
              </p>
            </div>
          );
        })}
      </div>

      {/* Active Team Members List */}
      <SectionCard
        title={`Active Members (${members.length})`}
        subtitle="Users with access to this tenant workspace"
      >
        {isLoading ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)] animate-pulse font-mono">
            Loading team members...
          </div>
        ) : error ? (
          <div className="p-4 rounded-xl border border-rose-500/20 bg-rose-500/5 text-xs text-rose-600 dark:text-rose-400 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : members.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            No team members found in this workspace.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Joined</th>
                  <th className="py-3 px-4">Last Active</th>
                  {isAdmin && <th className="py-3 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {members.map(member => {
                  const roleConfig = getRoleConfig(member.role);
                  const RoleIcon = roleConfig.icon;
                  const isCurrent = member.id === currentUser?.id || member.email === currentUser?.email;
                  const canModify = isAdmin && !member.isOwner && !isCurrent;

                  return (
                    <tr key={member.id} className="hover:bg-[var(--surface-subtle)]/50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-full bg-slate-200 dark:bg-slate-800 text-[var(--text-primary)] flex items-center justify-center font-bold text-xs shrink-0 font-display border border-[var(--border)]">
                            {member.picture ? (
                              <img src={member.picture} alt={member.name} className="h-full w-full rounded-full object-cover" />
                            ) : (
                              (member.name || member.email || 'U')[0].toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-[var(--text-primary)] flex items-center gap-1.5 truncate">
                              <span>{member.name}</span>
                              {isCurrent && (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                  You
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] truncate font-mono">
                              {member.email}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {isAdmin && !member.isOwner && !isCurrent ? (
                          <div className="relative inline-block">
                            <select
                              value={member.role}
                              onChange={(e) => handleRoleChange(member.id, e.target.value)}
                              className={`appearance-none pl-7 pr-8 py-1 rounded-lg text-xs font-bold border cursor-pointer ${roleConfig.badgeClass} focus:outline-none`}
                            >
                              {ROLE_DEFINITIONS.map(r => (
                                <option key={r.id} value={r.id} className="bg-[var(--surface)] text-[var(--text-primary)]">
                                  {r.label}
                                </option>
                              ))}
                            </select>
                            <RoleIcon className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <ChevronDown className="w-3 h-3 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none opacity-60" />
                          </div>
                        ) : (
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${roleConfig.badgeClass}`}>
                            <RoleIcon className="w-3.5 h-3.5" />
                            <span>{roleConfig.label}</span>
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-[11px] font-mono text-[var(--text-secondary)]">
                        {member.joinedAt ? new Date(member.joinedAt).toLocaleDateString() : '—'}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-[11px] font-mono text-[var(--text-muted)]">
                        {member.lastLoginAt ? new Date(member.lastLoginAt).toLocaleString() : 'Never'}
                      </td>

                      {isAdmin && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {canModify ? (
                            <button
                              onClick={() => setMemberToRemove(member)}
                              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-600 hover:bg-rose-500/10 active:scale-[0.95] transition-all"
                              title="Remove member from workspace"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="text-[10px] text-[var(--text-muted)] font-mono">Protected</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Pending Invitations Section (Admins only) */}
      {isAdmin && (
        <SectionCard
          title={`Pending Invitations (${invitations.length})`}
          subtitle="Invitations that have not yet been accepted by recipients"
        >
          {invitations.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-muted)]">
              No pending invitations. Click "Invite Team Member" above to invite teammates.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-3 px-4">Invited Email</th>
                    <th className="py-3 px-4">Role Assigned</th>
                    <th className="py-3 px-4">Sent Date</th>
                    <th className="py-3 px-4">Expires</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {invitations.map(invite => {
                    const roleConfig = getRoleConfig(invite.role);
                    const RoleIcon = roleConfig.icon;
                    const inviteUrl = `${window.location.origin}/invite?token=${invite.token}`;
                    const isCopied = copiedToken === invite.id;

                    return (
                      <tr key={invite.id} className="hover:bg-[var(--surface-subtle)]/50 transition-colors">
                        <td className="py-3 px-4 font-mono font-semibold text-[var(--text-primary)]">
                          {invite.email}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${roleConfig.badgeClass}`}>
                            <RoleIcon className="w-3.5 h-3.5" />
                            <span>{roleConfig.label}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-[11px] font-mono text-[var(--text-secondary)]">
                          {new Date(invite.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-[11px] font-mono text-[var(--text-muted)]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-amber-500" />
                            <span>{new Date(invite.expiresAt).toLocaleDateString()}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => copyToClipboard(inviteUrl, invite.id)}
                              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all active:scale-[0.95] ${
                                isCopied 
                                  ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30' 
                                  : 'border-[var(--border)] hover:bg-[var(--hover)] text-[var(--text-primary)]'
                              }`}
                              title="Copy 1-click shareable invite link"
                            >
                              {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{isCopied ? 'Copied' : 'Copy Link'}</span>
                            </button>

                            <button
                              onClick={() => handleRevokeInvite(invite.id)}
                              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-600 hover:bg-rose-500/10 active:scale-[0.95] transition-all"
                              title="Revoke invitation"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {/* Invite Member Modal */}
      {isInviteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-[var(--surface)] border border-[var(--border)] w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between p-5 border-b border-[var(--border)]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)]">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-sm text-[var(--text-primary)]">
                    Invite Teammate to Workspace
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Create a 7-day shareable invite link with pre-assigned permissions
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsInviteModalOpen(false)}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {createdInvite ? (
              <div className="p-6 space-y-4">
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-xs flex items-start gap-3">
                  <Check className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Invitation Created Successfully!</div>
                    <div className="mt-1 text-[11px] opacity-90">
                      Share the link below with <span className="font-mono font-bold">{createdInvite.email}</span>. They open it, set a password (or sign in, or use Google), and join as <span className="font-bold uppercase">{createdInvite.role}</span>.
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[var(--text-primary)] mb-1">
                    Shareable Invitation Link (Valid for 7 Days)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={createdInvite.inviteLink}
                      className="flex-1 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] font-mono text-xs text-[var(--text-primary)] select-all focus:outline-none"
                    />
                    <button
                      onClick={() => copyToClipboard(createdInvite.inviteLink, 'modal_link')}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-[0.97] ${
                        copiedToken === 'modal_link'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[var(--brand-primary)] text-white hover:brightness-105'
                      }`}
                    >
                      {copiedToken === 'modal_link' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedToken === 'modal_link' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border)] flex justify-end">
                  <button
                    onClick={() => setIsInviteModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-[var(--surface-subtle)] text-[var(--text-primary)] text-xs font-semibold hover:bg-[var(--hover)] transition"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateInvite} className="p-6 space-y-5">
                <div>
                  <label className="block text-xs font-bold text-[var(--text-primary)] mb-1.5">
                    Recipient Email Address
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      required
                      placeholder="teammate@company.com"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
                    />
                    <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[var(--text-primary)] mb-2">
                    Assign Role & Permissions
                  </label>
                  <div className="space-y-2.5">
                    {ROLE_DEFINITIONS.map(role => {
                      const Icon = role.icon;
                      const isSelected = inviteRole === role.id;
                      return (
                        <div
                          key={role.id}
                          onClick={() => setInviteRole(role.id)}
                          className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                            isSelected
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-subtle)]/30 ring-1 ring-[var(--brand-primary)]'
                              : 'border-[var(--border)] hover:bg-[var(--hover)]'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <div className={`p-1.5 rounded-lg ${role.badgeClass}`}>
                                <Icon className="w-4 h-4" />
                              </div>
                              <span className="font-bold text-xs text-[var(--text-primary)]">
                                {role.label}
                              </span>
                            </div>
                            <input 
                              type="radio" 
                              name="invite_role" 
                              checked={isSelected} 
                              onChange={() => setInviteRole(role.id)}
                              className="accent-[var(--brand-primary)]"
                            />
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)] mt-1 pl-8">
                            {role.description}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border)] flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsInviteModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--hover)] transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isInviting || !inviteEmail.trim()}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:brightness-105 active:scale-[0.97] transition-all disabled:opacity-50"
                  >
                    {isInviting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                    <span>{isInviting ? 'Generating...' : 'Create Invite Link'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Add User Manually Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-[var(--surface)] border border-[var(--border)] w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150" role="dialog" aria-label="Add user manually">
            <div className="flex items-center justify-between p-5 border-b border-[var(--border)]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)]">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display font-bold text-sm text-[var(--text-primary)]">Add User Manually</h3>
                  <p className="text-xs text-[var(--text-muted)]">Create a login with a temporary password. They must change it at first sign-in.</p>
                </div>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                aria-label="Close"
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {addedUser ? (
              <div className="p-6 space-y-4">
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-xs flex items-start gap-3">
                  <Check className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{addedUser.created ? 'Account created' : 'Existing account added'}</div>
                    <div className="mt-1 text-[11px] opacity-90">
                      {addedUser.created
                        ? <>Share these sign-in details with <span className="font-mono font-bold">{addedUser.email}</span>. They will be asked to set their own password at first sign-in.</>
                        : <><span className="font-mono font-bold">{addedUser.email}</span> already had a LOOMA account. They now have <span className="font-bold uppercase">{addedUser.role}</span> access here and keep their existing password.</>}
                    </div>
                  </div>
                </div>
                {addedUser.created && (
                  <div className="grid grid-cols-[auto_1fr_auto] items-center gap-2 text-xs">
                    <span className="font-bold text-[var(--text-secondary)]">Email</span>
                    <span className="font-mono text-[var(--text-primary)] break-all">{addedUser.email}</span>
                    <span />
                    <span className="font-bold text-[var(--text-secondary)]">Temporary password</span>
                    <span className="font-mono text-[var(--text-primary)] break-all">{addedUser.password}</span>
                    <button
                      onClick={() => copyToClipboard(`Email: ${addedUser.email}\nTemporary password: ${addedUser.password}\nSign in: ${window.location.origin}`, 'added_user')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-[0.97] ${copiedToken === 'added_user' ? 'bg-emerald-600 text-white' : 'bg-[var(--brand-primary)] text-white hover:brightness-105'}`}
                    >
                      {copiedToken === 'added_user' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedToken === 'added_user' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
                <div className="pt-3 border-t border-[var(--border)] flex justify-end">
                  <button
                    onClick={() => setIsAddModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-[var(--surface-subtle)] text-[var(--text-primary)] text-xs font-semibold hover:bg-[var(--hover)] transition"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleAddMember} className="p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1.5">
                    <span className="block text-xs font-bold text-[var(--text-primary)]">Full name</span>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={addForm.name}
                      onChange={(e) => setAddForm(form => ({ ...form, name: e.target.value }))}
                      className="w-full px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="block text-xs font-bold text-[var(--text-primary)]">Email (used to sign in)</span>
                    <input
                      type="email"
                      required
                      autoComplete="off"
                      placeholder="teammate@company.com"
                      value={addForm.email}
                      onChange={(e) => setAddForm(form => ({ ...form, email: e.target.value }))}
                      className="w-full px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
                    />
                  </label>
                </div>
                <label className="block space-y-1.5">
                  <span className="block text-xs font-bold text-[var(--text-primary)]">Temporary password (min. 8 characters)</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={addForm.password}
                      onChange={(e) => setAddForm(form => ({ ...form, password: e.target.value }))}
                      className="flex-1 px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] font-mono text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
                    />
                    <button
                      type="button"
                      onClick={generateTemporaryPassword}
                      className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-[var(--border)] text-xs font-bold text-[var(--text-secondary)] hover:bg-[var(--hover)] active:scale-[0.97] transition-all"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Generate</span>
                    </button>
                  </div>
                  <span className="block text-[11px] text-[var(--text-muted)]">If this email already has an account, it is only added to the workspace and keeps its own password.</span>
                </label>
                <div>
                  <span className="block text-xs font-bold text-[var(--text-primary)] mb-1.5">Role</span>
                  <div className="grid grid-cols-3 gap-2" role="radiogroup">
                    {ROLE_DEFINITIONS.map(role => {
                      const Icon = role.icon;
                      const isSelected = addForm.role === role.id;
                      return (
                        <button
                          key={role.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => setAddForm(form => ({ ...form, role: role.id }))}
                          className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-bold active:scale-[0.97] transition-all ${
                            isSelected
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-primary-subtle)]/30 ring-1 ring-[var(--brand-primary)] text-[var(--text-primary)]'
                              : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--hover)]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{role.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="pt-3 border-t border-[var(--border)] flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsAddModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--hover)] transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isAdding}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:brightness-105 active:scale-[0.97] transition-all disabled:opacity-50"
                  >
                    {isAdding ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                    <span>{isAdding ? 'Adding…' : 'Add User'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Remove Confirmation Dialog */}
      {memberToRemove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-[var(--surface)] border border-[var(--border)] w-full max-w-md rounded-2xl p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="p-2.5 rounded-xl bg-rose-500/10">
                <Trash2 className="w-5 h-5" />
              </div>
              <h3 className="font-display font-bold text-sm text-[var(--text-primary)]">
                Remove Team Member?
              </h3>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Are you sure you want to remove <span className="font-bold text-[var(--text-primary)]">{memberToRemove.name || memberToRemove.email}</span> ({memberToRemove.email}) from this workspace? They will immediately lose access to all financial data and ledgers.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setMemberToRemove(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--hover)] transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRemoving}
                onClick={handleConfirmRemove}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 active:scale-[0.97] transition-all disabled:opacity-50"
              >
                {isRemoving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>{isRemoving ? 'Removing...' : 'Remove Member'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
