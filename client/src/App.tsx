import React, { useState, useEffect } from 'react';
import { Sidebar } from './components/Sidebar.js';
import { ChatView } from './components/ChatView.js';
import { NewProjectModal } from './components/NewProjectModal.js';
import { Project } from './types.js';
import { fetchProjects, deleteProject } from './api.js';
import { AlertCircle, X } from 'lucide-react';

export const App: React.FC = () => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadProjects = async (preferredProjectId?: string) => {
    try {
      const data = await fetchProjects();
      setProjects(data);
      setErrorMessage(null);

      if (preferredProjectId) {
        const found = data.find((p) => p.id === preferredProjectId);
        if (found) {
          setActiveProject(found);
          return;
        }
      }

      // If active project is deleted or not selected, default to first project
      if (data.length > 0) {
        if (!activeProject || !data.some((p) => p.id === activeProject.id)) {
          setActiveProject(data[0]);
        }
      } else {
        setActiveProject(null);
      }
    } catch (err: any) {
      console.error('Failed to load projects:', err);
      setErrorMessage(err.message || 'Failed to load knowledge bases from server.');
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const handleSelectProject = (project: Project) => {
    setActiveProject(project);
  };

  const handleOpenModal = () => {
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
  };

  const handleProjectCreated = (newProjectId: string) => {
    setIsModalOpen(false);
    loadProjects(newProjectId);
  };

  const handleDeleteProject = async (projectId: string) => {
    try {
      await deleteProject(projectId);
      loadProjects();
    } catch (err: any) {
      console.error('Failed to delete project:', err);
      setErrorMessage(err.message || 'Failed to delete knowledge base.');
    }
  };

  return (
    <div className="app-container">
      {errorMessage && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '20px',
            zIndex: 9999,
            backgroundColor: '#881337',
            color: '#ffe4e6',
            border: '1px solid #d98578',
            borderRadius: '8px',
            padding: '12px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            boxShadow: '0 10px 25px rgba(0,0,0,0.5)',
          }}
        >
          <AlertCircle size={18} color="#efb0a7" />
          <span style={{ fontSize: '0.85rem', fontWeight: 500 }}>{errorMessage}</span>
          <button
            onClick={() => setErrorMessage(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#efb0a7',
              cursor: 'pointer',
              display: 'flex',
              padding: '2px',
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      <Sidebar
        projects={projects}
        activeProject={activeProject}
        onSelectProject={handleSelectProject}
        onOpenNewProjectModal={handleOpenModal}
        onDeleteProject={handleDeleteProject}
      />
      <ChatView
        project={activeProject}
        onOpenNewProjectModal={handleOpenModal}
        onProjectUpdated={() => loadProjects(activeProject?.id)}
      />
      <NewProjectModal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        onSuccess={handleProjectCreated}
      />
    </div>
  );
};

export default App;
