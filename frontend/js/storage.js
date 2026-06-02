const Storage = (() => {
    const KEY = "pipeline_projects";

    function getAll() {
        try {
            return JSON.parse(localStorage.getItem(KEY)) || {};
        } catch {
            return {};
        }
    }

    function saveAll(projects) {
        localStorage.setItem(KEY, JSON.stringify(projects));
    }

    function get(id) {
        const projects = getAll();
        return projects[id] || null;
    }

    function save(project) {
        const projects = getAll();
        projects[project.id] = project;
        saveAll(projects);
    }

    function create(name) {
        const id = "p_" + Date.now();
        const project = {
            id,
            name,
            createdAt: new Date().toISOString(),
            currentStep: 1,
            literature: [],
            mergedSkeleton: [],
            keypoints: {},
            prose: {},
        };
        save(project);
        return project;
    }

    function remove(id) {
        const projects = getAll();
        delete projects[id];
        saveAll(projects);
    }

    function update(id, patch) {
        const project = get(id);
        if (!project) return null;
        Object.assign(project, patch);
        save(project);
        return project;
    }

    return { getAll, get, save, create, remove, update };
})();
