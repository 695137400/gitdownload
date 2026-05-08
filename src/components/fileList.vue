<template>
    <div style="height: 100%; display: flex; flex-direction: column;">
        <div v-if="!isGitHubRepo" style="padding: 20px; text-align: center; color: #909399;">
            <p>请访问 GitHub 仓库页面</p>
        </div>
        <div v-else style="height: 100%; display: flex; flex-direction: column;">
            <div style="padding: 10px; border-bottom: 1px solid #e4e7ed;">
                <el-input
                    v-model="repoUrl"
                    placeholder="仓库地址"
                    size="small"
                    :disabled="true"
                >
                    <template slot="prepend">
                        <i class="el-icon-link"></i>
                    </template>
                </el-input>
            </div>
            <div v-if="loading" style="padding: 20px; text-align: center;">
                <i class="el-icon-loading"></i>
                <span style="margin-left: 10px;">加载中...</span>
            </div>
            <div v-else-if="error" style="padding: 20px; text-align: center; color: #f56c6c;">
                {{ error }}
            </div>
            <div v-else style="flex: 1; overflow: auto;">
                <el-tree
                    ref="fileTree"
                    :data="fileTreeData"
                    :props="treeProps"
                    node-key="path"
                    :default-expanded-keys="expandedKeys"
                    :expand-on-click-node="false"
                    @node-click="handleNodeClick"
                    @node-expand="handleNodeExpand"
                    @node-collapse="handleNodeCollapse"
                    highlight-current
                    style="background: transparent;"
                >
                    <span slot-scope="{ node, data }" class="tree-node">
                        <span>
                            <i :class="data.isFolder ? 'el-icon-folder' : 'el-icon-document'"></i>
                            <span>{{ data.name }}</span>
                        </span>
                        <span v-if="!data.isFolder" class="file-actions">
                            <el-button type="text" size="mini" @click.stop="downloadFile(data)" title="下载此文件">
                                <i class="el-icon-download"></i>
                            </el-button>
                        </span>
                    </span>
                </el-tree>
            </div>
            <div style="padding: 10px; border-top: 1px solid #e4e7ed;">
                <el-button type="primary" size="small" :disabled="selectedItems.length === 0" @click="downloadSelected" style="width: 100%;">
                    <i class="el-icon-download"></i>
                    下载选中项 ({{ selectedItems.length }})
                </el-button>
            </div>
        </div>
    </div>
</template>

<script>
import JSZip from 'jszip';

export default {
    name: "fileList",
    data() {
        return {
            repoUrl: '',
            owner: '',
            repo: '',
            branch: 'main',
            isGitHubRepo: false,
            fileTreeData: [],
            treeProps: {
                children: 'children',
                label: 'name'
            },
            expandedKeys: [],
            selectedItems: [],
            loading: false,
            error: '',
            folderContentsCache: {}
        };
    },
    created() {
        this.initGitHubRepo();
        window.addEventListener('popstate', this.handleUrlChange);
        setInterval(() => {
            if (window.location.href !== this.repoUrl) {
                this.initGitHubRepo();
            }
        }, 2000);
    },
    destroyed() {
        window.removeEventListener('popstate', this.handleUrlChange);
    },
    methods: {
        initGitHubRepo() {
            const match = window.location.href.match(/github\.com\/([^/]+)\/([^/]+)/);
            if (match) {
                this.owner = match[1];
                this.repo = match[2].split('/')[0].split('?')[0];
                this.repoUrl = window.location.href;
                this.isGitHubRepo = true;
                this.loadRepoContents();
            } else {
                this.isGitHubRepo = false;
                this.fileTreeData = [];
            }
        },
        handleUrlChange() {
            this.initGitHubRepo();
        },
        async loadRepoContents(path = '', isRoot = false) {
            if (this.loading && !isRoot) return;
            this.loading = true;
            this.error = '';

            try {
                const contents = await this.fetchDirectory(path);
                
                if (isRoot) {
                    this.fileTreeData = contents;
                    this.expandedKeys = contents.filter(item => item.isFolder).map(item => item.path);
                } else {
                    const node = this.findNodeByPath(this.fileTreeData, path);
                    if (node) {
                        this.$set(node, 'children', contents);
                    }
                }
                
                for (const item of contents) {
                    if (item.isFolder) {
                        this.folderContentsCache[item.path] = contents;
                    }
                }
            } catch (err) {
                if (isRoot) {
                    this.error = '加载失败: ' + err.message;
                }
            } finally {
                this.loading = false;
            }
        },
        async fetchDirectory(path = '') {
            const apiUrl = `https://api.github.com/repos/${this.owner}/${this.repo}/contents/${path}`;
            
            const response = await fetch(apiUrl, {
                headers: {
                    'Accept': 'application/vnd.github.v3+json'
                }
            });

            if (!response.ok) {
                if (response.status === 403) {
                    throw new Error('API请求次数超限，请稍后重试');
                } else if (response.status === 404) {
                    const treeResponse = await fetch(
                        `https://api.github.com/repos/${this.owner}/${this.repo}/git/trees/main?recursive=1`,
                        { headers: { 'Accept': 'application/vnd.github.v3+json' } }
                    );
                    if (treeResponse.ok) {
                        const treeData = await treeResponse.json();
                        return this.buildTreeFromFlatList(treeData.tree, path);
                    }
                }
                throw new Error(`API错误: ${response.status}`);
            }

            const contents = await response.json();
            return contents.map(item => ({
                name: item.name,
                path: item.path,
                isFolder: item.type === 'dir',
                download_url: item.download_url,
                type: item.type,
                sha: item.sha
            })).sort((a, b) => {
                if (a.isFolder && !b.isFolder) return -1;
                if (!a.isFolder && b.isFolder) return 1;
                return a.name.localeCompare(b.name);
            });
        },
        buildTreeFromFlatList(tree, parentPath) {
            const items = [];
            const pathSet = new Set();
            
            for (const item of tree) {
                const parts = item.path.split('/');
                const name = parts[parts.length - 1];
                
                if (parentPath === '') {
                    if (parts.length === 1) {
                        items.push({
                            name,
                            path: item.path,
                            isFolder: item.type === 'tree',
                            download_url: item.type === 'blob' ? `https://raw.githubusercontent.com/${this.owner}/${this.repo}/main/${item.path}` : null,
                            type: item.type === 'tree' ? 'dir' : 'file'
                        });
                        pathSet.add(item.path);
                    }
                } else {
                    const parentParts = parentPath.split('/');
                    if (parts.length === parentParts.length + 1 && parts.slice(0, -1).join('/') === parentPath) {
                        items.push({
                            name,
                            path: item.path,
                            isFolder: item.type === 'tree',
                            download_url: item.type === 'blob' ? `https://raw.githubusercontent.com/${this.owner}/${this.repo}/main/${item.path}` : null,
                            type: item.type === 'tree' ? 'dir' : 'file'
                        });
                        pathSet.add(item.path);
                    }
                }
            }
            
            return items.sort((a, b) => {
                if (a.isFolder && !b.isFolder) return -1;
                if (!a.isFolder && b.isFolder) return 1;
                return a.name.localeCompare(b.name);
            });
        },
        findNodeByPath(nodes, targetPath) {
            for (const node of nodes) {
                if (node.path === targetPath) {
                    return node;
                }
                if (node.children && node.children.length > 0) {
                    const found = this.findNodeByPath(node.children, targetPath);
                    if (found) return found;
                }
            }
            return null;
        },
        async handleNodeExpand(data) {
            if (data.isFolder && (!data.children || data.children.length === 0)) {
                await this.loadRepoContents(data.path);
            }
        },
        handleNodeCollapse() {
        },
        handleNodeClick(data) {
            const index = this.selectedItems.findIndex(item => item.path === data.path);
            if (index > -1) {
                this.selectedItems.splice(index, 1);
            } else {
                if (data.isFolder) {
                    this.selectFolder(data);
                } else {
                    this.selectedItems.push(data);
                }
            }
        },
        selectFolder(folder) {
            this.selectedItems.push(folder);
        },
        async downloadFile(file) {
            if (!file.download_url) {
                try {
                    const contents = await this.fetchDirectory(file.path);
                    await this.downloadFolderAsZip(file.path, contents);
                } catch (err) {
                    this.$message.error('下载失败: ' + err.message);
                }
                return;
            }

            try {
                const response = await fetch(file.download_url);
                const blob = await response.blob();
                this.saveBlobAsFile(blob, file.name);
                this.$message.success(`文件 ${file.name} 下载成功`);
            } catch (err) {
                this.$message.error('下载失败: ' + err.message);
            }
        },
        async downloadSelected() {
            if (this.selectedItems.length === 0) return;

            for (const item of this.selectedItems) {
                if (item.isFolder) {
                    try {
                        const contents = await this.fetchDirectory(item.path);
                        await this.downloadFolderAsZip(item.path, contents);
                    } catch (err) {
                        this.$message.error(`下载文件夹 ${item.name} 失败: ${err.message}`);
                    }
                } else {
                    await this.downloadFile(item);
                }
            }
            
            this.$message.success('下载任务已启动');
            this.selectedItems = [];
        },
        async downloadFolderAsZip(folderPath, contents) {
            const zip = new JSZip();
            
            await this.addFolderToZip(zip, folderPath, contents);
            
            const blob = await zip.generateAsync({ type: 'blob' });
            const folderName = folderPath.split('/').pop();
            this.saveBlobAsFile(blob, `${folderName}.zip`);
        },
        async addFolderToZip(zipFolder, folderPath, contents) {
            for (const item of contents) {
                if (item.isFolder) {
                    try {
                        const subContents = await this.fetchDirectory(item.path);
                        await this.addFolderToZip(zipFolder, item.path, subContents);
                    } catch (err) {
                        console.error(`加载子文件夹失败: ${item.path}`, err);
                    }
                } else {
                    try {
                        const response = await fetch(item.download_url);
                        const blob = await response.blob();
                        const relativePath = item.path.replace(/^[^/]+\//, '');
                        zipFolder.file(relativePath, blob);
                    } catch (err) {
                        console.error(`下载文件失败: ${item.path}`, err);
                    }
                }
            }
        },
        saveBlobAsFile(blob, fileName) {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }
    }
};
</script>

<style scoped>
.tree-node {
    display: flex;
    justify-content: space-between;
    align-items: center;
    width: 100%;
    padding-right: 10px;
}

.file-actions {
    opacity: 0;
    transition: opacity 0.3s;
}

.el-tree-node__content:hover .file-actions {
    opacity: 1;
}

.el-icon-folder {
    color: #E6A23C;
}

.el-icon-document {
    color: #409EFF;
}
</style>
